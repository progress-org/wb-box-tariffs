import cron from "node-cron";
import { WBApiService } from "./WBApiService.js";
import { GoogleSheetService } from "./GoogleSheetService.js";

/**
 * SchedulerService отвечает за запуск задач по расписанию.
 *
 * - Расписание:
 *
 * 1. Сбор тарифов WB: Ежечасно (0 минут каждого часа)
 * 2. Экспорт в Google Sheets: Ежедневно (в 00:05)
 */
export class SchedulerService {
    /** Запускает инициализационные задачи и настраивает cron-планировщик. */
    public static initialize(): void {
        console.log("[Scheduler] Инициализация планировщика...");

        // Запуск немедленных задач для получения первых данных
        this.runInitialJobs();

        // 1. Задача: Ежечасный сбор тарифов Wildberries
        // Выполняется в 00 минут каждого часа (например, 13:00, 14:00 и т.д.)
        cron.schedule(
            "0 * * * *",
            () => {
                console.log("[Scheduler] Запуск ежечасного сбора тарифов...");
                WBApiService.fetchAndSaveTariffs()
                    .then(() => console.log("[Scheduler] Ежечасный сбор завершен."))
                    .catch((error) => console.error("[Scheduler] Ошибка при ежечасном сборе:", error));
            },
            {
                timezone: "Europe/Moscow", // Используем часовой пояс Москвы
            },
        );

        // 2. Задача: Ежедневный экспорт в Google Sheets
        // Выполняется каждый день в 00:05
        cron.schedule(
            "5 0 * * *",
            () => {
                console.log("[Scheduler] Запуск ежедневного экспорта в Google Sheets..."); // <-- ДОБАВЛЕНО
                GoogleSheetService.exportTariffsToSheets()
                    .then(() => console.log("[Scheduler] Ежедневный экспорт завершен."))
                    .catch((error) => console.error("[Scheduler] Ошибка при ежедневном экспорте:", error));
            },
            {
                timezone: "Europe/Moscow",
            },
        );

        console.log("[Scheduler] Планировщик запущен. Задачи: Ежечасно (сбор), Ежедневно (экспорт в 00:05).");
    }

    /** Выполняет задачи сразу после старта, чтобы не ждать первого срабатывания cron. */
    private static runInitialJobs(): void {
        console.log("[Scheduler] Выполнение первоначального сбора данных...");

        // 1. Первоначальный сбор тарифов
        WBApiService.fetchAndSaveTariffs()
            .then(() => {
                console.log("[Scheduler] Первоначальный сбор завершен.");

                // Отображение данных для проверки после первого сбора
                WBApiService.displayAllTariffs();

                // 2. Первоначальный экспорт
                console.log("[Scheduler] Выполнение первоначального экспорта в Google Sheets...");
                return GoogleSheetService.exportTariffsToSheets();
            })
            .then(() => console.log("[Scheduler] Первоначальный экспорт завершен."))
            .catch((error) => console.error("[Scheduler] Ошибка при первоначальном сборе/экспорте:", error));
    }
}
