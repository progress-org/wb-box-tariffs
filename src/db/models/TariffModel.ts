import knex from "../knexInstance.js";
import { Knex } from "knex";

export interface Tariff {
    wb_id: number;
    name: string;
    coefficient: number;
    rate_date: string; // Формат 'YYYY-MM-DD'
    data_dump: any;
}

export class TariffModel {
    private static TABLE = "tariffs";

    /** Выполняет UPSERT (INSERT OR UPDATE) тарифа, используя уникальный индекс на (wb_id, rate_date). */
    public static async upsert(tariff: Tariff): Promise<void> {
        // Knex не поддерживает upsert "из коробки", используем raw SQL для PostgreSQL
        try {
            await knex.raw(
                `
                INSERT INTO ${TariffModel.TABLE} (wb_id, name, coefficient, rate_date, data_dump, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?::jsonb, NOW(), NOW())
                ON CONFLICT (wb_id, rate_date) DO UPDATE 
                SET 
                    name = EXCLUDED.name,
                    coefficient = EXCLUDED.coefficient,
                    data_dump = EXCLUDED.data_dump,
                    updated_at = NOW();
                `,
                [tariff.wb_id, tariff.name, tariff.coefficient, tariff.rate_date, JSON.stringify(tariff.data_dump)],
            );
        } catch (error) {
            // Ошибка при upsert. Безопасно получаем сообщение.
            const errorMessage = error instanceof Error ? error.message : String(error);
            console.error(`[DB Error] Failed to upsert tariff ${tariff.wb_id}:`, errorMessage);
        }
    }

    /** - Получает все тарифы за самую позднюю дату в таблице. Используется для получения самого свежего набора данных, независимо от текущей даты. */
    public static async getLatestTariffs(): Promise<Tariff[]> {
        // Находим максимальную дату rate_date, которая есть в БД
        const latestDateQuery = await knex(this.TABLE).max("rate_date as max_date").first();

        const latestDate = latestDateQuery ? latestDateQuery.max_date : null;

        if (!latestDate) {
            return [];
        }

        // Выбираем все тарифы по этой максимальной дате
        return knex(this.TABLE).select("*").where("rate_date", latestDate).orderBy("coefficient", "asc");
    }
}
