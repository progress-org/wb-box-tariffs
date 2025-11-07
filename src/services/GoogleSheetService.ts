import { GoogleSpreadsheet, GoogleSpreadsheetWorksheet } from "google-spreadsheet";
import { JWT } from "google-auth-library";
import { google } from "googleapis"; // НОВЫЙ ИМПОРТ: Клиент Google API
import knex from "../db/knexInstance.js";
import * as dotenv from "dotenv";
import { TariffModel } from "../db/models/TariffModel.js";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { Knex } from "knex";

// Загрузка переменных окружения
dotenv.config();

// Добавляем интерфейс для структуры файла ключа сервисного аккаунта
interface ServiceAccountCredentials {
    client_email: string;
    private_key: string;
}

/** GoogleSheetService отвечает за экспорт данных о тарифах из БД в Google Sheets. */
export class GoogleSheetService {
    // Получение переменных окружения
    private static readonly SHEET_ID = process.env.SHEET_ID;
    private static readonly KEYFILE_PATH = process.env.GOOGLE_KEYFILE_PATH;
    private static readonly SERVICE_ACCOUNT_EMAIL = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;

    // Заголовки для листа Google Sheets
    private static readonly HEADERS = ["ID Склада (Хэш)", "Название Склада", "Коэффициент Доставки", "Дата Вступления в Силу"];

    /** Выполняет авторизацию и возвращает JWT-клиент и объект GoogleSpreadsheet. */
    private static async getAuthAndDoc(): Promise<{ doc: GoogleSpreadsheet; auth: JWT }> {
        if (!this.SHEET_ID || !this.KEYFILE_PATH) {
            console.error("Не заданы переменные окружения SHEET_ID или GOOGLE_KEYFILE_PATH. Экспорт невозможен.");
            throw new Error("Google Sheets credentials missing.");
        }

        console.log("[Sheets] Авторизация в Google Sheets...");

        try {
            const __filename = fileURLToPath(import.meta.url);
            const __dirname = path.dirname(__filename);
            const keyFilePath = path.join(__dirname, "../../", this.KEYFILE_PATH);

            const keyFileContent = fs.readFileSync(keyFilePath, "utf-8");
            const credentials = JSON.parse(keyFileContent) as ServiceAccountCredentials;

            const serviceAccountAuth = new JWT({
                email: credentials.client_email,
                key: credentials.private_key,
                scopes: ["https://www.googleapis.com/auth/spreadsheets"],
            });

            const doc = new GoogleSpreadsheet(this.SHEET_ID, serviceAccountAuth);

            await doc.loadInfo();
            console.log(`[Sheets] Успешная авторизация. Таблица: ${doc.title}`);

            return { doc, auth: serviceAccountAuth };
        } catch (e) {
            const errorObject = e as Error & { code?: string };
            const errorMessage = errorObject.code === "ENOENT" ? `Файл не найден по пути: ${errorObject.message}` : errorObject.message;

            console.error("[Sheets] Ошибка при авторизации. Проверьте путь к ключу и его содержимое:", errorMessage);
            throw new Error("Authentication failed.");
        }
    }

    /** Извлекает данные о тарифах из БД и преобразует их в массив массивов строк для записи. */
    private static async getFormattedTariffs(): Promise<string[][]> {
        const tariffs = await TariffModel.getLatestTariffs();

        if (tariffs.length === 0) {
            console.warn("[Sheets] Не найдено тарифов для экспорта.");
            return [];
        }

        console.log(`[Sheets] Форматирование ${tariffs.length} записей для экспорта.`);

        const rows = tariffs.map((tariff) => [
            String(tariff.wb_id),
            String(tariff.name),
            Number(tariff.coefficient).toFixed(4),
            new Date(tariff.rate_date).toISOString().split("T")[0],
        ]);

        return rows;
    }

    /** Основной метод для экспорта всех тарифов в Google Sheet. Использует ПРЯМОЙ Sheets API Client для максимальной стабильности. */
    public static async exportTariffsToSheets(): Promise<void> {
        console.log("[Sheets] Запуск операции экспорта тарифов...");
        try {
            // Аутентификация, которая возвращает doc и JWT-клиент
            const { doc, auth } = await this.getAuthAndDoc();
            const dataRows = await this.getFormattedTariffs();

            if (dataRows.length === 0) {
                console.log("[Sheets] Экспорт пропущен, данные отсутствуют.");
                return;
            }

            // Получаем первый лист
            const sheet = doc.sheetsByIndex[0];

            console.log(`[Sheets] Запись данных в лист: ${sheet.title} (ID: ${sheet.sheetId})...`);

            // Создаем полный массив данных, включая заголовок как первую строку
            const rowsToExport = [this.HEADERS, ...dataRows];
            const numRows = rowsToExport.length;
            const numCols = this.HEADERS.length;

            // Определяем диапазон, который нужно обновить (например, 'A1:D71')
            const endCol = String.fromCharCode(65 + numCols - 1); // 65 = 'A'
            // Включаем название листа в диапазон, чтобы исключить ошибки, связанные с ID
            const range = `${sheet.title}!A1:${endCol}${numRows}`;

            console.log("[Sheets] Использование ПРЯМОГО Google Sheets API Client...");
            console.log(`[Sheets] Обновление диапазона: ${range} (${numRows} строк x ${numCols} столбцов)`);

            // 1. Создание прямого клиента Sheets API, передавая JWT-клиент в качестве авторизации
            // ФИНАЛЬНОЕ ИСПРАВЛЕНИЕ ТИПИЗАЦИИ: Используем 'as any' для обхода ошибки TypeScript
            const sheets = google.sheets({ version: "v4", auth } as any);

            // 2. Выполнение прямого вызова API values.update
            const response = await sheets.spreadsheets.values.update({
                spreadsheetId: this.SHEET_ID,
                range: range,
                valueInputOption: "USER_ENTERED",
                // Для прямого API-вызова данные передаются в 'requestBody'
                requestBody: {
                    values: rowsToExport,
                },
            });

            // Результат находится в response.data
            const updatedCells = response.data.updatedCells;

            console.log(`[Sheets] Успешный ответ API: обновлено ${updatedCells} ячеек.`);
            console.log(`[Sheets] Успешно записано ${dataRows.length} строк в Google Sheet. Экспорт завершен.`);
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            console.error("[Sheets] Критическая ошибка при экспорте в Google Sheets:", errorMessage);

            // ЛОГИРОВАНИЕ ПОЛНОГО ТРЕЙСА ОШИБКИ ДЛЯ ДИАГНОСТИКИ
            if (error instanceof Error && error.stack) {
                console.error("[Sheets] Stack Trace:", error.stack);
            } else if (error && typeof error === "object") {
                console.error("[Sheets] Детали ошибки (не-Error объект):", JSON.stringify(error, null, 2));
            }

            if (this.SERVICE_ACCOUNT_EMAIL) {
                console.log(`[Sheets] Убедитесь, что сервисный аккаунт (${this.SERVICE_ACCOUNT_EMAIL}) имеет права редактора в таблице.`);
            }
        }
    }
}
