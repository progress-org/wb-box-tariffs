FROM node:20-alpine AS deps-prod

# Stage 1: Install production dependencies
WORKDIR /app

# Only copy necessary files for dependency installation
COPY ./package*.json .

# Install dependencies, omitting dev dependencies
RUN npm install --omit=dev

FROM deps-prod AS build

# Stage 2: Install dev dependencies and build the app
# Install dev dependencies needed for the build process (like TypeScript, tsx, knex, etc.)
RUN npm install --include=dev

# Copy all source files for compilation
COPY . .

# Run the build script to generate the 'dist' folder
RUN npm run build

# Миграции не компилируются в TS, но нужны в dist для финального образа.
COPY src/postgres/migrations ./dist/postgres/migrations

FROM node:20-alpine AS prod

# Stage 3: Final, lean production image
WORKDIR /app

# 1. Copy package files (for context/metadata)
COPY --from=build /app/package*.json .

# 2. Copy production node_modules (the only files copied from deps-prod)
COPY --from=deps-prod /app/node_modules ./node_modules

# 3. Copy compiled application code
COPY --from=build /app/dist ./dist

# 4. CRITICAL: Copy Knex assets (config and migration files)
#    Эти файлы необходимы для 'npm run migrate' при старте контейнера.

# ИСПРАВЛЕНО: Копируем knexfile.js из dist/ в корень контейнера.
COPY --from=build /app/dist/knexfile.js .

# 4b. ИСПРАВЛЕНО: Копируем папку с миграциями. 
#     Мы используем полный путь ИЗ стадии 'build' (/app/src/db/postgres/migrations) 
#     и копируем его в ПАПКУ В КОРНЕ '/app/migrations'.
#     ВНИМАНИЕ: knexfile.cjs должен быть настроен на поиск миграций в папке './migrations'.
COPY --from=build /app/dist/postgres/migrations ./migrations

# 🚨 ДЕБАГ: Добавляем RUN ls, чтобы увидеть, что лежит в папке migrations
RUN ls -R /app/migrations

# 🚨 ДЕБАГ: Добавляем RUN ls, чтобы увидеть, что лежит в корне /app
RUN ls -R /app
# --------------------------------------------------------------------