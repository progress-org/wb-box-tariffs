import { GoogleSpreadsheet, GoogleSpreadsheetWorksheet } from "google-spreadsheet";
import { JWT } from "google-auth-library";
import { google } from "googleapis";
import * as dotenv from "dotenv";
// Мы используем getLatestTariffs, который уже есть в вашей модели
import { TariffModel, Tariff } from "../db/models/TariffModel.js";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { format } from "date-fns";

// Загрузка переменных окружения
dotenv.config();

interface ServiceAccountCredentials {
    client_email: string;
    private_key: string;
}

const APP_ID = "WB_TARIFF_EXPORTER";
const TARGET_SHEET_NAME = "stocks_coefs"; // Имя листа согласно ТЗ

/** GoogleSheetService отвечает за экспорт данных о тарифах из БД в Google Sheets. */
export class GoogleSheetService {
    // --- ИЗМЕНЕНО: Читаем список ID ---
    // Ожидаем формат: SHEET_IDS=id1,id2,id3
    private static readonly SHEET_IDS = process.env.SHEET_IDS;
    private static readonly KEYFILE_PATH = process.env.GOOGLE_KEYFILE_PATH;
    private static readonly SERVICE_ACCOUNT_EMAIL = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;

    private static jwtClient: JWT;

    // (Переименовано в 'Дата Тарифа' для ясности)
    private static readonly HEADERS = ["ID Склада (Хэш)", "Название Склада", "Коэффициент Доставки", "Дата Тарифа"];

    /** - Инициализирует клиента JWT для авторизации сервисного аккаунта. Использует подход чтения ключа из JSON файла. */
    private static async authorize(): Promise<JWT> {
        // Если клиент уже создан, используем его повторно
        if (GoogleSheetService.jwtClient) {
            return GoogleSheetService.jwtClient;
        }

        // --- ИЗМЕНЕНО: Проверяем SHEET_IDS (множественное число) ---
        if (!this.SHEET_IDS || !this.KEYFILE_PATH) {
            console.error(`[${APP_ID}] Критическая ошибка авторизации: SHEET_IDS или GOOGLE_KEYFILE_PATH не установлены.`);
            throw new Error("Google Sheets credentials missing.");
        }

        console.log(`[${APP_ID}] Авторизация в Google Sheets...`);

        try {
            const __filename = fileURLToPath(import.meta.url);
            const __dirname = path.dirname(__filename);
            const keyFilePath = path.join(__dirname, "../../", this.KEYFILE_PATH);

            const keyFileContent = fs.readFileSync(keyFilePath, "utf-8");
            const credentials = JSON.parse(keyFileContent) as ServiceAccountCredentials;

            // Инициализация JWT клиента
            GoogleSheetService.jwtClient = new JWT({
                email: credentials.client_email,
                key: credentials.private_key,
                scopes: ["https://www.googleapis.com/auth/spreadsheets"],
            });

            console.log(`[${APP_ID}] JWT Клиент авторизован.`);
            return GoogleSheetService.jwtClient;
        } catch (e) {
            const errorObject = e as Error & { code?: string };
            const errorMessage = errorObject.code === "ENOENT" ? `Файл ключа не найден по пути: ${this.KEYFILE_PATH}` : errorObject.message;

            console.error(`[${APP_ID}] Ошибка авторизации. Проверьте ключ и его содержимое:`, errorMessage);
            throw new Error("Authentication failed.");
        }
    }

    /** Форматирует массив тарифов в массив массивов для записи в Google Sheets. */
    private static formatTariffs(tariffs: Tariff[]): (string | number)[][] {
        return tariffs.map((tariff) => [
            String(tariff.wb_id),
            String(tariff.name),
            Number(tariff.coefficient).toFixed(4),
            // Используем format для надежного получения даты
            format(new Date(tariff.rate_date), "yyyy-MM-dd"),
        ]);
    }

    /** Находит или создает рабочий лист с именем "stocks_coefs". */
    private static async getOrCreateSheet(doc: GoogleSpreadsheet): Promise<GoogleSpreadsheetWorksheet> {
        // 1. Поиск существующего листа по названию
        let sheet = doc.sheetsByTitle[TARGET_SHEET_NAME];

        if (sheet) {
            console.log(`[${APP_ID}] Найден существующий лист: ${TARGET_SHEET_NAME}.`);
            return sheet;
        }

        // 2. Создание нового листа
        console.log(`[${APP_ID}] Создание нового листа: ${TARGET_SHEET_NAME}`);
        sheet = await doc.addSheet({ title: TARGET_SHEET_NAME });
        return sheet;
    }

    /** Основной метод для экспорта всех тарифов в Google Sheet. Реализует логику N таблиц (файлов). */
    public static async exportTariffsToSheets(): Promise<void> {
        console.log(`[${APP_ID}] Запуск операции экспорта в (N) таблиц...`);

        try {
            // 1. Авторизация (получаем JWT один раз)
            const auth = await this.authorize();

            // 2. Динамическое создание Sheets API клиента
            const sheets = google.sheets({ version: "v4", auth } as any);

            // 3. Получаем АКТУАЛЬНЫЕ тарифы (ОДИН РАЗ)
            // (Используем getLatestTariffs, а не N дат)
            const latestTariffs = await TariffModel.getLatestTariffs();

            if (latestTariffs.length === 0) {
                console.log(`[${APP_ID}] Не найдено актуальных тарифов для экспорта.`);
                return;
            }

            // 4. Форматируем данные (ОДИН РАЗ)
            const dataRows = this.formatTariffs(latestTariffs);
            const rowsToExport = [this.HEADERS, ...dataRows];
            const numRows = rowsToExport.length;
            const numCols = this.HEADERS.length;

            // 5. Получаем N идентификаторов таблиц
            const sheetIds = (this.SHEET_IDS || "")
                .split(",")
                .map((id) => id.trim())
                .filter((id) => id.length > 0);

            if (sheetIds.length === 0) {
                console.warn(`[${APP_ID}] В .env не найдены SHEET_IDS. Экспорт не выполнен.`);
                return;
            }

            console.log(`[${APP_ID}] Обнаружено ${sheetIds.length} таблиц (N) для экспорта.`);

            // 6. Итерируем по каждой ТАБЛИЦЕ (ФАЙЛУ)
            for (const sheetId of sheetIds) {
                try {
                    console.log(`[${APP_ID}] Обработка таблицы ID: ${sheetId}...`);

                    // 6a. Загружаем метаданные SpreadSheet
                    const doc = new GoogleSpreadsheet(sheetId, auth);
                    await doc.loadInfo();

                    // 6b. Находим или создаем лист "stocks_coefs"
                    const targetSheet = await this.getOrCreateSheet(doc);

                    // 6c. Определяем диапазон
                    const endCol = String.fromCharCode(65 + numCols - 1); // 65 = 'A'
                    const range = `${targetSheet.title}!A1:${endCol}${numRows}`;

                    // 6d. Записываем данные с помощью прямого Sheets API (BatchUpdate)
                    console.log(`[${APP_ID}] Запись данных в лист: ${targetSheet.title} (${dataRows.length} строк)...`);

                    await sheets.spreadsheets.values.batchUpdate({
                        spreadsheetId: sheetId,
                        requestBody: {
                            valueInputOption: "USER_ENTERED",
                            data: [
                                {
                                    range: range,
                                    values: rowsToExport,
                                },
                            ],
                        },
                    });

                    console.log(`[${APP_ID}] -> Экспорт в таблицу ID ${sheetId} (лист "${targetSheet.title}") завершен.`);
                } catch (error) {
                    const errorMessage = error instanceof Error ? error.message : String(error);
                    console.error(`[${APP_ID}] Ошибка при экспорте в таблицу ID ${sheetId}:`, errorMessage);
                    // Продолжаем цикл, даже если один лист не удался
                }
            }

            console.log(`[${APP_ID}] Процесс экспорта в N=${sheetIds.length} таблиц завершен.`);
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            console.error(`[${APP_ID}] Критическая ошибка при экспорте в Google Sheets:`, errorMessage);

            if (this.SERVICE_ACCOUNT_EMAIL) {
                console.log(`[${APP_ID}] NOTE: Убедитесь, что сервисный аккаунт (${this.SERVICE_ACCOUNT_EMAIL}) имеет права редактора в таблицах.`);
            }
        }
    }
}
