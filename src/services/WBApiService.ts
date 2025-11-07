import { Tariff, TariffModel } from "../db/models/TariffModel.js";
import * as dotenv from "dotenv";
import axios, { AxiosResponse } from "axios";

// Импортируем Knex для прямого доступа к БД
import knex from "../db/knexInstance.js";

dotenv.config();

// Константы
const { WB_TARIFS_URL, WB_API_KEY } = process.env;

// WB_TARIFS_URL должен быть установлен в .env, например:
// WB_TARIFS_URL="https://common-api.wildberries.ru/api/v1/tariffs/box"
// WB_API_KEY="eyJh...ваш_токен"

export class WBApiService {
    /** Извлекает данные о тарифах Wildberries и сохраняет их в базу данных. */
    public static async fetchAndSaveTariffs(): Promise<void> {
        if (!WB_TARIFS_URL || !WB_API_KEY) {
            console.error("[WB API] WB_TARIFS_URL или WB_API_KEY не установлены в .env. Пропуск сбора данных.");
            return;
        }

        // 1. Формируем дату для запроса
        const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
        const fullUrl = `${WB_TARIFS_URL}?date=${today}`;

        console.log(`[WB API] Запуск сбора тарифов с URL: ${fullUrl}`);

        try {
            // 2. Делаем запрос с заголовками авторизации, используя AXIOS
            const response: AxiosResponse<any> = await axios.get(fullUrl, {
                headers: {
                    // Стандарт: 'Authorization: Bearer <token>'.
                    "Authorization": WB_API_KEY.startsWith("Bearer ") ? WB_API_KEY : `Bearer ${WB_API_KEY}`,
                    "Content-Type": "application/json",
                },
            });

            // Axios автоматически парсит JSON и выбрасывает ошибку для не-2xx статусов.
            const data = response.data; // Получаем данные напрямую

            // Проверяем старую структуру (response.data.warehouseList), которую вы предоставили
            const warehouseListOld = data?.response?.data?.warehouseList;
            const rateDateStringOld = data?.response?.data?.dtTillMax;

            if (Array.isArray(warehouseListOld) && rateDateStringOld) {
                console.log("[WB API] Использована старая структура ответа (response.data.warehouseList).");
                return WBApiService.processTariffs(warehouseListOld, rateDateStringOld);
            }

            // Пробуем новую/прямую структуру для common-api.wildberries.ru (если изменилась)
            const directWarehouseList = data.warehouses || data.warehouseList;
            const directRateDate = data.date || data.dtTillMax; // Пытаемся найти дату на верхнем уровне

            if (!Array.isArray(directWarehouseList) || !directRateDate) {
                console.error("[WB API] Критическая ошибка: Не удалось найти массив тарифов в ответе WB API. Проверьте актуальную структуру ответа.");
                return;
            }

            console.log("[WB API] Использована прямая структура ответа (warehouses/date).");
            return WBApiService.processTariffs(directWarehouseList, directRateDate);
        } catch (error) {
            // Обработка ошибок Axios (включая не-2xx статусы и проблемы с сетью)
            if (axios.isAxiosError(error) && error.response) {
                const status = error.response.status;
                const statusText = error.response.statusText;
                // Попытка получить сообщение об ошибке из тела ответа
                const errorData = JSON.stringify(error.response.data || {});
                throw new Error(`\n\nОшибка WB API: HTTP ${status} (${statusText}). Ответ: ${errorData.substring(0, 200)}...`);
            }
            console.error("[WB API] Критическая ошибка при сборе и сохранении тарифов:", error instanceof Error ? error.message : String(error));
        }
    }

    private static async processTariffs(warehouseList: any[], rateDateString: string): Promise<void> {
        const rateDate = new Date(rateDateString).toISOString().split("T")[0]; // Формат YYYY-MM-DD
        let processedCount = 0;

        const upsertPromises: Promise<void>[] = [];

        for (const item of warehouseList) {
            // Используем warehouseName для создания уникального ID тарифа (хэшируем имя)
            const wb_id = WBApiService.simpleHash(item.warehouseName);

            // Используем boxDeliveryCoefExpr как наш ключевой "коэффициент"
            const coefficientStr = item.boxDeliveryCoefExpr;

            // Проверка на '-' и преобразование в число
            const coefficient = coefficientStr && coefficientStr !== "-" ? parseFloat(coefficientStr.replace(",", ".")) : 0; // 0 или другое дефолтное значение для отсутствующих

            const tariffData: Tariff = {
                wb_id: wb_id,
                name: item.warehouseName,
                coefficient: coefficient,
                rate_date: rateDate,
                data_dump: item, // Сохраняем полный дамп исходных данных
            };

            // Добавляем обещание upsert в массив
            upsertPromises.push(TariffModel.upsert(tariffData));
            processedCount++;
        }

        // Ожидаем завершения всех операций upsert параллельно
        await Promise.all(upsertPromises);

        console.log(`[WB API] Успешно обработано (сохранено/обновлено) ${processedCount} тарифов на дату ${rateDate}.`);
    }

    /** Тестовая функция: Получает и отображает все сохраненные тарифы из БД. */
    public static async displayAllTariffs(): Promise<void> {
        try {
            console.log("\n--- [DB] Запрос всех тарифов ---");
            // Выполняем запрос на выборку всех записей из таблицы 'tariffs'
            const tariffs = await knex("tariffs").select("*");

            if (tariffs.length === 0) {
                console.log("[DB] Тарифы не найдены.");
                return;
            }

            console.log(`[DB] Найдено тарифов: ${tariffs.length}`);

            // Выводим первые 5 записей для проверки
            tariffs.slice(0, 5).forEach((t, index) => {
                // Коррекция: Приводим дату к строковому формату YYYY-MM-DD для чистого вывода
                const displayDate = t.rate_date instanceof Date ? t.rate_date.toISOString().split("T")[0] : t.rate_date;

                console.log(`[${index + 1}] ID: ${t.wb_id}, Склад: ${t.name}, Коэффициент: ${t.coefficient}, Дата: ${displayDate}`);
            });

            if (tariffs.length > 5) {
                console.log(`... (Отображены только первые 5 из ${tariffs.length} записей)`);
            }
            console.log("--- [DB] Запрос завершен ---\n");
        } catch (error) {
            console.error("[DB] Ошибка при отображении тарифов:", error);
        }
    }

    /**
     * Простая функция хэширования для создания стабильного ID на основе имени склада.
     *
     * @param str Строка для хэширования.
     * @returns Числовой хэш.
     */
    private static simpleHash(str: string): number {
        let hash = 0;
        if (str.length === 0) return hash;
        for (let i = 0; i < str.length; i++) {
            const char = str.charCodeAt(i);
            hash = (hash << 5) - hash + char;
            hash |= 0; // Преобразование в 32bit целое
        }
        // Убедимся, что ID положительный
        return Math.abs(hash);
    }
}
