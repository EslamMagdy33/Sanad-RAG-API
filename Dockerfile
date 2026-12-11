# ---------- 1) build the React frontend ----------
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---------- 2) build the .NET API ----------
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/Sanad.Domain/*.csproj src/Sanad.Domain/
COPY src/Sanad.Application/*.csproj src/Sanad.Application/
COPY src/Sanad.Infrastructure/*.csproj src/Sanad.Infrastructure/
COPY src/Sanad.Api/*.csproj src/Sanad.Api/
RUN dotnet restore src/Sanad.Api/Sanad.Api.csproj
COPY src/ src/
RUN dotnet publish src/Sanad.Api/Sanad.Api.csproj -c Release -o /app/publish --no-restore

# ---------- 3) final image ----------
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS final
WORKDIR /app
COPY --from=build /app/publish ./
COPY --from=web /web/dist ./wwwroot
RUN mkdir -p /app/storage && chown -R $APP_UID /app/storage
USER $APP_UID
ENV ASPNETCORE_ENVIRONMENT=Production
EXPOSE 8080
ENTRYPOINT ["dotnet", "Sanad.Api.dll"]