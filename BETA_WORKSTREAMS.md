# BETA — coordination / ZERO FLAWS

## Current baseline
- Identity preview: branch beta-identity, docs/index.html, https://mingalevd88-stack.github.io/BETA./
- Identity 0.6: visual studio, existing local profile editor, global glass, pointer sliders, six categories and three presets. Browser/real-device QA pending.
- Original Liquid: app/liquid.html, v40; do not replace the approved Pure Mercury HD+ v24 material or v31 physics.
- Original player: app/player.html, Signature Catalog v2.
- Approved reference: design/approved.html. Main branch remains unchanged by Identity preview.

## Workstreams
Each separate chat should begin by reading the current files and this plan. A chat is not an autonomous background worker. Create a separate branch from an inspected current baseline before changing shared code; never overwrite another workstream's files. Do not merge before review and tests.

| Stream | Scope | Suggested branch |
|---|---|---|
| Identity | Profile, personalization studio, shared materials and component motion | beta-identity (existing) |
| Liquid | Original onboarding cores, performance, search and selection retention | beta-liquid |
| Player | Playback, EQ, lyrics, queue, system media controls with OS limits | beta-player |
| Experience | Navigation, onboarding-to-player connection, cross-device layout and icon editor | beta-experience |
| Core | Accounts, legal catalog and import, storage and sync | beta-core |
| Zero Flaws | Regression, real device performance, accessibility, security, independent reviews | beta-qa |
| Early Access | Release criteria, feedback, staged distribution | beta-early-access |

The approved dependency order is Identity → Liquid → Player → Experience → Core → Zero Flaws → Integration → Early Access. Parallel work is suitable for isolated research, tests and prototypes; integration depends on upstream decisions. Branch names except beta-identity are suggestions, not claims that branches already exist.

## Rules
- User benefit before revenue; subscription later.
- Preserve approved 3D cores, one active mood, persistent selections, My Flow on home, no "world ready" banner.
- Motion inspired by Telegram/iOS, in Beta's own dark glass and liquid metal design.
- Keep a direct browser preview link for each review. Do not overwrite the Identity Pages preview from another stream.
- Report actual checks and failures; no fake passing tests or claims of 11/10 quality.
- Avoid putting secrets or personal data in the public repository.

## Отложенные замечания с проверки Identity 342687b

Задачи ниже остаются открыты до согласования своего этапа. Изображения хранятся отдельно от репозитория.

- [ ] **Player · полноэкранный плеер** (1000073594.jpg). При прокрутке вверх и вниз обложка должна двигаться синхронно с остальным содержимым. Проверить начало и конец прокрутки, текст, кнопки и увеличенный шрифт. Исключить перекрытия. Проверить прозрачность подложки поверх списка треков и ярких обоев — текст и элементы предыдущего экрана не должны мешать чтению и управлению.
- [ ] **Experience · лента настроений на главной** (1000073593.jpg). Проверить ширину видимой области и контейнера, отступы слева и справа, горизонтальную прокрутку в обе стороны, изменение ориентации. Первая и последняя карточки должны полностью входить в экран в крайних положениях. Каждую подпись можно прочитать целиком.

## Проверка Димы 27 декабря · f048cbe

Рабочая ветка `identity/review-20261226`. Разрешён переход от исправлений Identity к Liquid. После Liquid нужна личная проверка до начала Player. Слияние и выпуск отдельно.

### Identity
- Signature 1 и 2. На обоях между отдельными вращающимися тонкими орбитами виден фон. Объёмное ядро, тёплый свет и серебристые блики сохраняются. Сверить с PNG v3.5 на главной и в профиле, проверить прозрачность и движение в WebGL и CPU, сохранить ID и остальные материалы.
- Поиск. На касании, наборе и Tab один скруглённый индикатор фокуса без внутреннего прямоугольника. Проверить Chromium и WebKit, свайпы и живые ползунки.

### Liquid
- До первого пригодного к взаимодействию кадра Liquid сохранить главную, без плашки загрузки и тёмной паузы. Измерить холодный и повторный вход. При сбое доступны объяснение и повтор.
- В app/index.html проверить возврат кнопкой и системным жестом, быстрые повторения, задержку и отказ загрузки. Визуально проверить экран, попадание по кнопкам, состояние звука, доступность навигации, отсутствие чёрного кадра.
- Раздел «Выбрано в Liquid» в библиотеке. После перезапуска отдельно видны выбранные исполнители и конкретные песни. Добавление и удаление отражаются сразу. Выбор исполнителя не ставит лайк. Отличать одноимённых по источнику и ID.
- Сфера перемешивает доступную музыку выбранных исполнителей и выбранные песни, без дублей и немедленного повтора при наличии альтернативы. «Открыть мой мир» меняет настройки. Проверить пустой выбор, частичную и полную недоступность, локальные файлы и реальное воспроизведение тестового сигнала.

### Player · после проверки Liquid
- «Далее» во время воспроизведения. Подготовить следующий доступный источник заранее, измерить интервал до фактического звука на тёплой и холодной сети. Ограничить ожидание, пропустить недоступное, при исчерпании очереди объяснить ошибку. Проверить фоновые команды медиасессии и блокировку экрана в рамках возможностей ОС.
- Сохранить проверки обложки, прокрутки и прозрачности выше.

### Experience
- Видимый блок «Могут вам понравиться» на главной. Проверить персонализацию, обновление после изменения Liquid и понятное пустое состояние. Сохранить проверку ленты настроений выше.

### Core
- Проверять метаданные, дубликаты, некорректные длительности, включая 72-часовые записи. Предусмотреть отдельный режим намеренно длинного контента.
- Проверять рекомендации по жанрам, выбранным песням, языку и вкусам. Настройки предпочтений доступны пользователю, без запрета стран. Только источники с правом воспроизведения и доступные локальные файлы.
