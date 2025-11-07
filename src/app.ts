import { SchedulerService } from "./services/SchedulerService.js";
import knex from "./db/knexInstance.js";

/**
 * Основная функция приложения:
 *
 * 1. Запускает миграции базы данных.
 * 2. Инициализирует планировщик (SchedulerService), который берет на себя:
 *
 * - Сбор данных (Ежечасно).
 * - Экспорт данных (Ежедневно).
 *
 * 3. Приложение остается активным для работы планировщика.
 */
async function main() {
    try {
        // 1. Инициализация и миграции базы данных
        console.log("Starting DB migration...");
        await knex.migrate.latest();
        console.log("DB migration completed successfully.");

        // 2. Запуск планировщика, который управляет сбором и экспортом
        SchedulerService.initialize();

        // Важно: Мы не вызываем knex.destroy(), так как приложение должно оставаться активным
        // для работы планировщика и постоянного доступа к БД.
    } catch (error) {
        console.error("Critical error in main application:", error);
        // В случае критической ошибки, пытаемся закрыть Knex
        await knex.destroy().catch(() => {});
        process.exit(1);
    }
}

// Запуск приложения
main();
