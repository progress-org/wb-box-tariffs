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

    /** Выполняет операцию UPSERT (INSERT OR UPDATE) для тарифа, используя UNIQUE индекс на (wb_id, rate_date). */
    public static async upsert(tariff: Tariff): Promise<void> {
        // Knex не имеет встроенного upsert, поэтому используем raw SQL для PostgreSQL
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
            // --- ИСПРАВЛЕННЫЙ БЛОК CATCH ---
            // Проверяем, является ли ошибка экземпляром Error, чтобы безопасно получить .message
            const errorMessage = error instanceof Error ? error.message : String(error);
            console.error(`[DB Error] Failed to upsert tariff ${tariff.wb_id}:`, errorMessage);
        }
    }

    /** - Получает все тарифы за самую позднюю дату в таблице (самые свежие данные), отсортированные по возрастанию коэффициента. */
    public static async getLatestTariffs(): Promise<Tariff[]> {
        // 1. Находим самую позднюю дату тарифа, которая есть в таблице
        const latestDateQuery = await knex(this.TABLE).max("rate_date as max_date").first();

        const latestDate = latestDateQuery ? latestDateQuery.max_date : null;

        if (!latestDate) {
            return [];
        }

        // 2. Выбираем все тарифы, соответствующие этой самой поздней дате
        return knex(this.TABLE).select("*").where("rate_date", latestDate).orderBy("coefficient", "asc"); // Сортировка по возрастанию коэффициента
    }
}
