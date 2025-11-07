import { GoogleSpreadsheet, GoogleSpreadsheetWorksheet } from "google-spreadsheet";
import { JWT } from "google-auth-library";
import { google } from "googleapis";
import knex from "../db/knexInstance.js";
import * as dotenv from "dotenv";
import { TariffModel } from "../db/models/TariffModel.js";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { Knex } from "knex";

// Загрузка переменных окружения
dotenv.config();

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
            // Более краткая обработка ошибки.
            const errorMessage = errorObject.code === "ENOENT" ? `Файл ключа не найден по пути: ${this.KEYFILE_PATH}` : errorObject.message;

            console.error("[Sheets] Ошибка авторизации. Проверьте ключ и его содержимое:", errorMessage);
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
            // Фиксируем коэффициент до 4 знаков
            Number(tariff.coefficient).toFixed(4),
            // Получаем только дату
            new Date(tariff.rate_date).toISOString().split("T")[0],
        ]);

        return rows;
    }

    /** Основной метод для экспорта всех тарифов в Google Sheet. Использует прямой Sheets API Client. */
    public static async exportTariffsToSheets(): Promise<void> {
        console.log("[Sheets] Запуск операции экспорта тарифов...");
        try {
            const { doc, auth } = await this.getAuthAndDoc();
            const dataRows = await this.getFormattedTariffs();

            if (dataRows.length === 0) {
                console.log("[Sheets] Экспорт пропущен, данные отсутствуют.");
                return;
            }

            const sheet = doc.sheetsByIndex[0];

            console.log(`[Sheets] Запись данных в лист: ${sheet.title}...`);

            // Создаем полный массив данных, включая заголовок
            const rowsToExport = [this.HEADERS, ...dataRows];
            const numRows = rowsToExport.length;
            const numCols = this.HEADERS.length;

            // Определяем диапазон, который нужно обновить
            const endCol = String.fromCharCode(65 + numCols - 1); // 65 = 'A'
            const range = `${sheet.title}!A1:${endCol}${numRows}`;

            console.log("[Sheets] Обновление диапазона через прямой Google Sheets API Client...");
            console.log(`[Sheets] Обновление диапазона: ${range} (${numRows} строк x ${numCols} столбцов)`);

            // Создание прямого клиента Sheets API
            // Обход ошибки TypeScript с помощью 'as any'
            const sheets = google.sheets({ version: "v4", auth } as any);

            // Выполнение вызова API values.update
            const response = await sheets.spreadsheets.values.update({
                spreadsheetId: this.SHEET_ID,
                range: range,
                valueInputOption: "USER_ENTERED",
                requestBody: {
                    values: rowsToExport,
                },
            });

            const updatedCells = response.data.updatedCells;

            console.log(`[Sheets] Успешно записано ${dataRows.length} строк (обновлено ${updatedCells} ячеек). Экспорт завершен.`);
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            console.error("[Sheets] Критическая ошибка при экспорте в Google Sheets:", errorMessage);

            // Минимальная диагностика ошибки
            if (error instanceof Error && error.stack) {
                console.error("[Sheets] Детали:", error.stack.split("\n")[0]);
            }

            if (this.SERVICE_ACCOUNT_EMAIL) {
                console.log(`[Sheets] NOTE: Убедитесь, что сервисный аккаунт (${this.SERVICE_ACCOUNT_EMAIL}) имеет права редактора в таблице.`);
            }
        }
    }
}
