import { SchedulerService } from "./services/SchedulerService.js";
import knex from "./db/knexInstance.js";

/**
 * Основная точка входа в приложение. Запускает миграции базы данных и инициализирует планировщик для сбора тарифов (ежечасно) и экспорта в Google Sheets
 * (ежедневно).
 */
async function main() {
    try {
        console.log("Starting DB migration...");
        await knex.migrate.latest();
        console.log("DB migration completed successfully.");

        SchedulerService.initialize();

        // Приложение остается активным для работы планировщика.
        // Не вызываем knex.destroy()
    } catch (error) {
        console.error("Critical error in main application:", error);
        // В случае критической ошибки, пытаемся закрыть Knex
        await knex.destroy().catch(() => {});
        process.exit(1);
    }
}

// Запуск приложения
main();
