import { Tariff, TariffModel } from "../db/models/TariffModel.js";
import * as dotenv from "dotenv";
import axios, { AxiosResponse } from "axios";
import knex from "../db/knexInstance.js";

dotenv.config();

// Константы
const { WB_TARIFS_URL, WB_API_KEY } = process.env;

export class WBApiService {
    /** Извлекает данные о тарифах Wildberries и сохраняет их в базу данных. */
    public static async fetchAndSaveTariffs(): Promise<void> {
        if (!WB_TARIFS_URL || !WB_API_KEY) {
            console.error("[WB API] WB_TARIFS_URL или WB_API_KEY не установлены в .env. Пропуск сбора данных.");
            return;
        }

        const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
        const fullUrl = `${WB_TARIFS_URL}?date=${today}`;

        console.log(`[WB API] Запуск сбора тарифов с URL: ${fullUrl}`);

        try {
            const response: AxiosResponse<any> = await axios.get(fullUrl, {
                headers: {
                    // Добавление 'Bearer' при необходимости
                    "Authorization": WB_API_KEY.startsWith("Bearer ") ? WB_API_KEY : `Bearer ${WB_API_KEY}`,
                    "Content-Type": "application/json",
                },
            });

            const data = response.data;

            // Гибкая обработка двух возможных структур ответа WB
            const warehouseListOld = data?.response?.data?.warehouseList;
            const rateDateStringOld = data?.response?.data?.dtTillMax;

            if (Array.isArray(warehouseListOld) && rateDateStringOld) {
                console.log("[WB API] Использована старая структура ответа (response.data.warehouseList).");
                return WBApiService.processTariffs(warehouseListOld, rateDateStringOld);
            }

            const directWarehouseList = data.warehouses || data.warehouseList;
            const directRateDate = data.date || data.dtTillMax;

            if (!Array.isArray(directWarehouseList) || !directRateDate) {
                console.error("[WB API] Критическая ошибка: Не удалось найти массив тарифов в ответе WB API.");
                return;
            }

            console.log("[WB API] Использована прямая структура ответа (warehouses/date).");
            return WBApiService.processTariffs(directWarehouseList, directRateDate);
        } catch (error) {
            if (axios.isAxiosError(error) && error.response) {
                const status = error.response.status;
                const statusText = error.response.statusText;
                const errorData = JSON.stringify(error.response.data || {});
                throw new Error(`\n\nОшибка WB API: HTTP ${status} (${statusText}). Ответ: ${errorData.substring(0, 200)}...`);
            }
            console.error("[WB API] Критическая ошибка при сборе и сохранении тарифов:", error instanceof Error ? error.message : String(error));
        }
    }

    /** Обрабатывает полученный список тарифов и сохраняет их в БД с использованием UPSERT. */
    private static async processTariffs(warehouseList: any[], rateDateString: string): Promise<void> {
        const rateDate = new Date(rateDateString).toISOString().split("T")[0]; // YYYY-MM-DD
        let processedCount = 0;

        const upsertPromises: Promise<void>[] = [];

        for (const item of warehouseList) {
            const wb_id = WBApiService.simpleHash(item.warehouseName);
            const coefficientStr = item.boxDeliveryCoefExpr;

            const coefficient = coefficientStr && coefficientStr !== "-" ? parseFloat(coefficientStr.replace(",", ".")) : 0;

            const tariffData: Tariff = {
                wb_id: wb_id,
                name: item.warehouseName,
                coefficient: coefficient,
                rate_date: rateDate,
                data_dump: item, // Сохраняем полный дамп
            };

            upsertPromises.push(TariffModel.upsert(tariffData));
            processedCount++;
        }

        await Promise.all(upsertPromises);

        console.log(`[WB API] Успешно обработано (сохранено/обновлено) ${processedCount} тарифов на дату ${rateDate}.`);
    }

    /** Тестовая функция: Получает и отображает все сохраненные тарифы из БД. */
    public static async displayAllTariffs(): Promise<void> {
        try {
            console.log("\n--- [DB] Запрос всех тарифов ---");
            const tariffs = await knex("tariffs").select("*");

            if (tariffs.length === 0) {
                console.log("[DB] Тарифы не найдены.");
                return;
            }

            console.log(`[DB] Найдено тарифов: ${tariffs.length}`);

            // Выводим первые 5 записей для проверки
            tariffs.slice(0, 5).forEach((t, index) => {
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

    /** Простая функция хэширования для создания стабильного ID на основе имени склада. */
    private static simpleHash(str: string): number {
        let hash = 0;
        if (str.length === 0) return hash;
        for (let i = 0; i < str.length; i++) {
            const char = str.charCodeAt(i);
            hash = (hash << 5) - hash + char;
            hash |= 0; // Преобразование в 32bit целое
        }
        return Math.abs(hash); // Убедимся, что ID положительный
    }
}
