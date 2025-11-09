import cron from "node-cron";
import { WBApiService } from "./WBApiService.js";
import { GoogleSheetService } from "./GoogleSheetService.js";

/** SchedulerService отвечает за запуск задач по расписанию. Обеспечивает ежечасный сбор тарифов WB и ежедневный экспорт в Google Sheets. */
export class SchedulerService {
    /** Запускает инициализационные задачи и настраивает cron-планировщик. */
    public static initialize(): void {
        console.log("[Scheduler] Инициализация планировщика...");

        // Запуск немедленных задач для получения первых данных
        this.runInitialJobs();

        // Ежечасный сбор тарифов Wildberries (в 00 минут каждого часа)
        cron.schedule(
            "0 * * * *",
            () => {
                console.log("[Scheduler] Запуск ежечасного сбора тарифов...");
                WBApiService.fetchAndSaveTariffs()
                    .then(() => console.log("[Scheduler] Ежечасный сбор завершен."))
                    // Улучшенное логирование: выводим только сообщение об ошибке
                    .catch((error) => console.error("[Scheduler] Ошибка при ежечасном сборе:", error.message || error));
            },
            {
                timezone: "Europe/Moscow",
            },
        );

        // Ежедневный экспорт в Google Sheets (в 00:05)
        cron.schedule(
            "5 0 * * *",
            () => {
                console.log("[Scheduler] Запуск ежедневного экспорта в Google Sheets...");
                GoogleSheetService.exportTariffsToSheets()
                    .then(() => console.log("[Scheduler] Ежедневный экспорт завершен."))
                    // Улучшенное логирование: выводим только сообщение об ошибке
                    .catch((error) => console.error("[Scheduler] Ошибка при ежедневном экспорте:", error.message || error));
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

        WBApiService.fetchAndSaveTariffs()
            .then(() => {
                console.log("[Scheduler] Первоначальный сбор завершен.");

                WBApiService.displayAllTariffs();

                console.log("[Scheduler] Выполнение первоначального экспорта в Google Sheets...");
                return GoogleSheetService.exportTariffsToSheets();
            })
            .then(() => console.log("[Scheduler] Первоначальный экспорт завершен."))
            // Улучшенное логирование: выводим только сообщение об ошибке
            .catch((error) => console.error("[Scheduler] Ошибка при первоначальном сборе/экспорте:", error.message || error));
    }
}
