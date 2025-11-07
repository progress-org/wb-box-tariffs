import knex, { Knex } from "knex";
// Используем .ts для работы с tsx в режиме dev
import knexConfig from "../config/knex/knexfile.js";
import * as dotenv from "dotenv";

dotenv.config();

// Поскольку knexfile.ts экспортирует ТОЛЬКО ОДНУ конфигурацию (development ИЛИ production),
// мы просто используем этот экспортированный объект напрямую.

// Проверяем, если конфигурация обернута в 'default' (CommonJS-экспорт)
const resolvedKnexConfig = (knexConfig as any).default || knexConfig;

// Проверка на корректность: если объект не является объектом Knex.Config,
// это означает, что импорт не удался.
if (!resolvedKnexConfig || typeof resolvedKnexConfig.client !== "string") {
    console.error(`[DB Init Error] Критическая ошибка: Не удалось получить действительную конфигурацию Knex.`);
    process.exit(1);
}

// Инициализируем экземпляр Knex
const db: Knex = knex(resolvedKnexConfig);

export default db;
