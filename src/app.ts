import knex from "./db/knexInstance.js";
import { WBApiService } from "./services/WBApiService.js";

/**
 * Основная функция приложения:
 *
 * 1. Запускает миграции базы данных.
 * 2. Собирает данные WB и сохраняет их (UPSERT) в БД.
 * 3. Отображает сохраненные данные для проверки.
 * 4. Закрывает соединение с БД.
 */
async function main() {
    try {
        // 1. Инициализация и миграции базы данных
        console.log("Starting DB migration...");
        await knex.migrate.latest();
        console.log("DB migration completed successfully.");

        // 2. Сбор данных WB и сохранение в БД
        // await WBApiService.fetchAndSaveTariffs();

        // 3. Отображение сохраненных данных для проверки
        await WBApiService.displayAllTariffs();

        // 4. Завершение работы Knex
        await knex.destroy();
        console.log("Database connection closed.");
    } catch (error) {
        console.error("Critical error in main application:", error);
        // Важно закрыть Knex даже при ошибке
        await knex.destroy().catch(() => {});
    }
}

// Запуск приложения
main();
