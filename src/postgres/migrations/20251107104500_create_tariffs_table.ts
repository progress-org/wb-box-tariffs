import { Knex } from "knex";

// Интерфейс для удобства типизации
// interface Tariff {
//     wb_id: number;
//     name: string;
//     coefficient: number;
//     rate_date: string;
//     data_dump: any;
// }

export async function up(knex: Knex): Promise<void> {
    console.log("Applying migration: create_tariffs_table");
    return knex.schema.createTable("tariffs", (table) => {
        table.increments("id").primary();
        // ID тарифа от WB, не может быть NULL
        table.integer("wb_id").notNullable();

        table.string("name", 255).notNullable();
        // Используем decimal для точного хранения коэффициента
        table.decimal("coefficient", 10, 4).notNullable();

        // Дата, на которую актуальны данные (только дата, без времени)
        table.date("rate_date").notNullable();

        // Полный дамп данных WB в формате JSON
        table.jsonb("data_dump");

        // Автоматические поля для времени создания и обновления
        table.timestamps(true, true);

        // Уникальный индекс: гарантирует, что один и тот же тариф (wb_id)
        // может быть записан только один раз в день (rate_date).
        // Это ключ для нашей логики UPSERT.
        table.unique(["wb_id", "rate_date"]);
    });
}

export async function down(knex: Knex): Promise<void> {
    console.log("Rolling back migration: create_tariffs_table");
    return knex.schema.dropTable("tariffs");
}
