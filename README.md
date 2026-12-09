# WaveCord

Клиентский мод для десктопного Discord (Windows), который транслирует в статус
«Слушает…» трек, воспроизводимый с телефона через облачную синхронизацию
аккаунта **Яндекс Музыки** или **VK Музыки** (плеер на ПК может быть закрыт).
Мод встраивает вкладку **Music Sync** (раздел **WaveCord**) в настройки Discord
и ставит Listening-активность через `LOCAL_ACTIVITY_UPDATE`.

По архитектуре — аналог Vencord / BetterDiscord: одиночный `WaveCordInstaller.exe`
на Go вшивает через `//go:embed` собранный мод прямо в `resources\app`
выбранной ветки Discord.

## Структура проекта

```
WaveCord/
├── build.bat                      # единая сборка под Windows
├── Makefile                       # то же для Git Bash / WSL
├── package.json                   # esbuild + ws + protobufjs
├── esbuild.config.js              # собирает renderer + main (ws вшит в main)
├── tsconfig.json
├── LICENSE                        # GNU GPLv3
├── installer/
│   ├── go.mod                     # module wavecord/installer
│   ├── main.go                    # TUI: поиск веток, меню, kill/launch, embed
│   └── mod/                       # <-- встраивается в WaveCordInstaller.exe через go:embed
│       ├── package.json           # name=wavecord, main=index.js
│       ├── index.js               # Electron main: CSP, цепочка preload, IPC, ws
│       ├── preload/
│       │   └── preload.js         # contextBridge window.WaveCord, инъекция renderer
│       └── renderer/
│           └── renderer.js        # esbuild-бандл (из mod/renderer/**/*.ts)
└── mod/
    ├── main/
    │   ├── package.json           # источник -> копируется в installer/mod/
    │   └── index.js               # источник -> esbuild -> installer/mod/index.js
    ├── preload/
    │   └── preload.js             # источник -> копируется в installer/mod/preload/
    └── renderer/
        ├── index.ts               # entry
        ├── webpack.ts             # поиск модулей, инъекция вкладки, диспетчер
        ├── providers/
        │   ├── ynison.proto        # реконструкция proto Ynison (ВНИМАНИЕ: см. ниже)
        │   ├── yandex.ts           # Ynison WebSocket-синхронизация
        │   └── vk.ts               # поллинг users.get?fields=status_audio
        └── ui/
            └── SettingsTab.tsx    # React-вкладка настроек (Discord's React)
```

## Что куда пишется патчером

`WaveCordInstaller.exe` распаковывает встроенные файлы в
`%LocalAppData%\Discord\app-1.0.xxxx\resources\app\` (loose-папка `app`
перекрывает `app.asar`, поэтому Discord грузит наш `index.js`):

```
resources/app/package.json
resources/app/index.js
resources/app/preload/preload.js
resources/app/renderer/renderer.js
```

`index.js` ослабляет CSP, подменяет preload у всех `BrowserWindow` на наш
(с цепочкой к оригинальному preload Discord) и затем `require("../app.asar")`,
запуская настоящий Discord.

## Сборка под Windows

### Требования
- Go 1.21+
- Node.js 18+ (и npm)
- Discord (любая ветка) закрыт на момент патча (инсталлятор закроет его сам)

### Шаги

```bat
cd WaveCord
build.bat
```

`build.bat` делает:
1. `npm install`
2. `node esbuild.config.js` → `installer\mod\renderer\renderer.js` и `installer\mod\index.js` (в `index.js` вшит `ws`)
3. копирует `mod\main\package.json` и `mod\preload\preload.js` в `installer\mod\`
4. `go build -ldflags "-s -w" -o ..\WaveCordInstaller.exe` в `installer\`

На выходе — `WaveCord\WaveCordInstaller.exe` (один файл, всё вшито).

> Флаг `-H windowsgui` намеренно убран: инсталлятор запускается с консольным
> TUI-меню, чтобы пользователь видел список веток и выбор действий.

### Альтернатива вручную
```bat
npm install
node esbuild.config.js
copy /Y mod\main\package.json installer\mod\package.json
copy /Y mod\preload\preload.js installer\mod\preload\preload.js
cd installer
set GOOS=windows
set GOARCH=amd64
go build -ldflags "-s -w" -o ..\WaveCordInstaller.exe .
```

## Запуск

```
WaveCordInstaller.exe
```
- Показывает найденные ветки Discord (Stable/PTB/Canary/Dev) с версией, путём
  и статусом («Чистый» / «Патч установлен» / «Занят: Vencord» / «Не найден»).
- Выберите номер ветки → действие:
  1. Установить/обновить патч
  2. Удалить патч
  3. Включить авто-восстановление после авто-обновления Discord (задача
     `WaveCordAutoPatch` в Планировщике Windows, срабатывает при входе в систему)
  4. Удалить авто-восстановление
  0. Назад

После установки откройте Discord → Настройки → **WaveCord → Music Sync**,
выберите сервис, нажмите «Войти через аккаунт», авторизуйтесь в открывшемся
окне (OAuth-токен перехватывается автоматически). Запустите трек на телефоне в
приложении сервиса — статус «Слушает…» появится в профиле Discord.

## Конфиг

`%AppData%\WaveCord\config.json` — токены и настройки (provider, enabled,
showProgress, showOpenButton, titleMode).

## ВАЖНЫЕ ОГОВОРКИ (читать перед использованием)

1. **Discord internals меняются часто.** Поиск модулей (`webpackChunkdiscord_app`
   push-трюк, `FluxDispatcher`, массив секций настроек, утилита `mp:external`)
   написан устойчиво, но после крупных обновлений Discord идентификаторы
   секций (`keybinds`/`integrations`) или экспорт секций могут измениться —
   тогда вкладка не добавится, пока не поправите `findSettingsSections()` в
   `mod/renderer/webpack.ts`. Это нормально для любого клиентского мода.

2. **OAuth client_id.** В `mod/main/index.js` зашиты публичные `client_id`
   официальных мобильных клиентов Яндекс Музыки и VK. Они могут быть отозваны
   провайдером. При необходимости зарегистрируйте собственные приложения и
   подставьте свои `client_id`/`redirect_uri` в `OAUTH_URLS`.

3. **Ynison protobuf — реконструкция.** `mod/renderer/providers/ynison.proto` —
   наилучшая реконструкция бинарного протокола синхронизации Яндекс Музыки;
   официальная схема не публикуется. **Номера полей могут не совпадать с
   текущим протоколом.** Чтобы сверить:
   - перехватите WebSocket-фреймы на
     `wss://ynison.yandex.net/api/v1/player/sync` (mitmproxy/Wireshark);
   - декодируйте бинарные фреймы (`protoc --decode_raw`) и сопоставьте номера
     полей со схемой в `ynison.proto`;
   - поправьте `.proto`, пересоберите renderer (`node esbuild.config.js`).
   Декодер написан устойчиво к отсутствию/несовпадению полей: мод не падает,
   но трек не отрисуется, пока схема не совпала.

4. **Cover art.** Обложки проксируются через `mp:external/<base64url>` (с
   fallback на встроенную утилиту Discord). Для надёжного отображения обложки в
   Listening-активности рекомендуется зарегистрировать приложение в Discord
   Developer Portal и проставить его `application_id` в `buildActivity()`
   (`mod/renderer/webpack.ts`). Без `application_id` текст «Слушает…»
   отображается, обложка может не показаться.

5. **VK не отдаёт позицию воспроизведения** через `users.get` — поэтому для VK
   прогресс-бар не строится (таймкод выключен автоматически).

6. **ToS.** Клиентские моды Discord не запрещены ToS напрямую, но модифицируют
   клиент. Используйте на свой риск; разработчик ответственности не несёт.

## Лицензия

Copyright (C) 2026 Kanzy-dev

Эта программа — свободное ПО: вы можете распространять и/или изменять её на
условиях лицензии GNU General Public License v3.0, опубликованной Free Software
Foundation, либо (по вашему выбору) любой более поздней версии.

Программа распространяется в надежде, что она будет полезной, но БЕЗ КАКИХ-ЛИБО
ГАРАНТИЙ; даже без неявной гарантии ТОВАРНОГО ВИДА или ПРИГОДНОСТИ ДЛЯ КОНКРЕТНОЙ
ЦЕЛИ. См. [LICENSE](./LICENSE) и
<https://www.gnu.org/licenses/gpl-3.0.html>.
