import globals from "globals";
// Импорт плагинов и конфигураций через новый пакет `typescript-eslint`
import tseslint from "typescript-eslint";
import importPlugin from "eslint-plugin-import";

/** Flat Configuration (ESLint v9) Конфигурация включает все правила из старого .eslintrc.cjs и правила игнорирования из .eslintignore. */
export default [
    // 1. Настройка игнорируемых файлов (замена .eslintignore)
    {
        ignores: [
            "/node_modules",
            "/dist",
            "/build",
            ".env",
            "*.json",
            // Добавляем игнорирование CJS файла, который не должен быть проверен
            ".eslintrc.cjs",
        ],
    },

    // 2. Базовые рекомендуемые правила для TypeScript
    // Использует languageOptions.parser для настройки TS-парсера
    ...tseslint.configs.recommended,

    // 3. Кастомные правила и настройки
    {
        files: ["**/*.ts"], // Применяем к TypeScript файлам

        // Настройка среды и глобальных переменных
        languageOptions: {
            // Устанавливаем globals для Node.js
            globals: {
                ...globals.node,
                // Добавляем поддержку ESNext (type: module)
                es2022: true,
            },
            parserOptions: {
                // Указываем путь к вашему tsconfig.json для правильной работы плагина
                project: "./tsconfig.json",
                sourceType: "module",
            },
        },

        // Подключение плагинов
        plugins: {
            import: importPlugin,
        },

        // Перенос ваших кастомных правил
        rules: {
            // Разрешаем использование `any`
            "@typescript-eslint/no-explicit-any": "off",
            // Разрешаем пустые функции
            "@typescript-eslint/no-empty-function": "off",
            // Разрешаем console.log
            "no-console": "off",
            // Разрешаем использование `require` в конфиг-файлах
            "@typescript-eslint/no-var-requires": "off",
            // Разрешаем использование относительных импортов
            "import/no-relative-parent-imports": "off",
            // Отключаем требование явного типа возвращаемого значения для экспортируемых функций
            "@typescript-eslint/explicit-module-boundary-types": "off",
        },
    },
];
