// Lightweight, zero-dependency internationalization (i18n) for GravityBot Studio.
// Adding a new language only requires adding a locale entry to I18N_MESSAGES and SUPPORTED_LANGUAGES.

const SUPPORTED_LANGUAGES = ['en', 'ru'];

const LANGUAGE_META = {
  en: { code: 'en', locale: 'en-US', nativeName: 'English' },
  ru: { code: 'ru', locale: 'ru-RU', nativeName: 'Русский' }
};

const I18N_MESSAGES = {
  en: {
    // Common
    'common.cancel': 'Cancel',
    'common.save': 'Save',
    'common.create': 'Create',
    'common.delete': 'Delete',
    'common.remove': 'Remove',
    'common.close': 'Close',
    'common.add': 'Add',
    'common.open': 'Open',
    'common.edit': 'Edit',
    'common.rename': 'Rename',
    'common.show': 'Show',
    'common.hide': 'Hide',
    'common.pin': 'Pin',
    'common.unpin': 'Unpin',
    'common.pause': 'Pause',
    'common.resume': 'Resume',
    'common.enable': 'Enable',
    'common.disable': 'Disable',
    'common.connected': 'Connected',
    'common.disabled': 'Disabled',
    'common.signIn': 'Sign in',
    'common.signOut': 'Sign out',
    'common.copy': 'Copy',
    'common.copied': 'Copied',
    'common.copyFailed': 'Could not copy',
    'common.confirm': 'Confirm',
    'common.none': 'None',
    'common.default': 'Default',
    'common.watch': 'Watch',
    'common.latest': 'Latest',
    'common.send': 'Send',
    'common.stop': 'Stop',
    'common.search': 'Search',
    'common.options': 'Options',
    'common.bots': 'Bots',
    'common.groups': 'Groups',
    'common.hidden': 'Hidden',
    'common.schedules': 'Schedules',
    'common.settings': 'Settings',
    'common.connectors': 'Connectors',
    'common.requestFailed': 'Request failed ({status})',

    // Plural forms (en: one / other)
    'plural.bot.one': '{count} Bot',
    'plural.bot.other': '{count} Bots',
    'plural.unread.one': '{count} unread message',
    'plural.unread.other': '{count} unread messages',
    'plural.line.one': '{count} line',
    'plural.line.other': '{count} lines',

    // Time & dates
    'time.now': 'now',
    'time.minutesShort': '{count}m',
    'time.today': 'Today',
    'time.todayAt': 'Today {time}',
    'time.yesterday': 'Yesterday',
    'time.yesterdayAt': 'Yesterday {time}',
    'time.lessThanSec': '<1s',
    'time.secShort': '{s}s',
    'time.minSecShort': '{m}m {s}s',

    // Sidebar & navigation
    'sidebar.ariaBots': 'Bots',
    'sidebar.ariaConversations': 'Conversations',
    'sidebar.searchTitle': 'Search (⌘K)',
    'sidebar.searchAria': 'Search bots and messages',
    'sidebar.createBotTitle': 'Create New Bot (⌘N)',
    'sidebar.createBot': 'Create New Bot',
    'sidebar.templates': 'Bot Templates',
    'sidebar.settingsTitle': 'Settings (⌘,)',
    'sidebar.connectorsTitle': 'Antigravity Connectors',
    'sidebar.connectorsConnectedTitle': 'Connectors ({count} connected)',
    'sidebar.connectorsConnectedAria': 'Connectors, {count} connected',
    'sidebar.empty': 'No Bots yet.<br/>Click <strong>+</strong> to create one.',
    'sidebar.pinnedAbove': 'Pinned above',
    'sidebar.dragBotsHere': 'Drag Bots here',
    'sidebar.newBotInSection': 'New Bot in {name}',
    'sidebar.sectionOptions': 'Section options',
    'sidebar.sectionOptionsFor': 'Section options for {name}',
    'sidebar.newGroupTitle': 'New group chat (⇧⌘N)',
    'sidebar.newGroup': 'New group chat',
    'sidebar.topicOptions': 'Topic options',
    'sidebar.optionsFor': 'Options for {name}',
    'sidebar.renameAria': 'Rename {name}',
    'sidebar.needsAttention': 'Needs your attention',
    'sidebar.unreadAria': '{count} unread',

    // Preview / status
    'status.needsOk': 'Needs your OK',
    'status.askedQuestion': 'Asked a question',
    'status.scheduleNeedsInput': 'Schedule needs input',
    'status.working': 'Working…',
    'status.draft': 'Draft: {text}',
    'status.taskUpdate': 'Task update',
    'status.sayHi': 'Say hi to get started',

    // Empty welcome screen
    'empty.title': 'Create your first Bot',
    'empty.subtitle': 'Pick a ready template to start right away, or create a custom Bot and tell it what to do in chat.',
    'empty.createBot': 'Create New Bot',
    'empty.templates': 'Bot Templates',

    // Chat header & find bar & composer
    'chat.showSidebarTitle': 'Show sidebar (⌘B)',
    'chat.showSidebarAria': 'Show sidebar',
    'chat.allBots': 'All Bots',
    'chat.backToBots': 'Back to Bots',
    'chat.botDetailsTitle': 'Bot details (⌘⇧I)',
    'chat.botDetailsAria': 'Bot details',
    'chat.options': 'Chat options',
    'chat.findAria': 'Find in conversation',
    'chat.findLabel': 'Find in chat',
    'chat.findPlaceholder': 'Find in chat…',
    'chat.prevMatch': 'Previous match',
    'chat.nextMatch': 'Next match',
    'chat.closeFindTitle': 'Close (Esc)',
    'chat.closeFindAria': 'Close find bar',
    'chat.toolsTitle': 'Add topic, skill, or schedule',
    'chat.toolsAria': 'Chat tools',
    'chat.messageLabel': 'Message',
    'chat.messagePlaceholder': 'Message…',
    'chat.modelTitle': 'Model',
    'chat.modelAria': 'Choose model',
    'chat.stopRunAria': 'Stop current run',
    'chat.sendMessageAria': 'Send message',
    'chat.resizeDrawerAria': 'Resize Bot details panel',
    'chat.closePanelAria': 'Close panel',

    // Dialog: Create / Edit Bot
    'dlg.bot.createTitle': 'Create New Bot',
    'dlg.bot.editTitle': 'Edit {name}',
    'dlg.bot.nameLabel': 'Bot name',
    'dlg.bot.namePlaceholder': 'Name your Bot',
    'dlg.bot.roleLabel': 'Role',
    'dlg.bot.rolePlaceholder': 'Role (optional, e.g. Chief of Staff)',
    'dlg.bot.iconAria': 'Bot icon',
    'dlg.bot.colorAria': 'Bot color',
    'dlg.bot.colorChoiceAria': '{color} color',
    'dlg.bot.detailsLabel': 'Details (optional)',
    'dlg.bot.detailsPlaceholder': 'Details (optional — or just tell your Bot what to do in chat)',

    // Dialog: Templates
    'dlg.templates.title': 'Bot Templates',
    'dlg.templates.empty': 'No Bot templates available yet.',
    'dlg.templates.subtitle': 'Start from a ready Bot template, then customize it anytime in chat.',
    'dlg.templates.optionalSchedule': 'Optional schedule',
    'dlg.templates.ready': 'ready',

    // Dialog: Section
    'dlg.section.newTitle': 'New section',
    'dlg.section.editTitle': 'Edit section',
    'dlg.section.nameLabel': 'Section name',
    'dlg.section.namePlaceholder': 'Section name (e.g. Engineering, Personal)',
    'dlg.section.optionalSummary': 'Shared instructions & lead (optional)',
    'dlg.section.sharedContext': 'Shared context',
    'dlg.section.sharedContextPlaceholder': 'Shared notes for every Bot in this section…',
    'dlg.section.leadBot': 'Lead Bot',
    'dlg.section.noLead': 'No lead',

    // Dialog: Group
    'dlg.group.title': 'New group chat',
    'dlg.group.hint': 'Pick 2 to 6 Bots to collaborate together.',
    'dlg.group.nameLabel': 'Group name',
    'dlg.group.namePlaceholder': 'Group name (optional)',
    'dlg.group.create': 'Create group',

    // Dialog: Routine / Schedules / Package / Topic / Palette / Shortcuts
    'dlg.routine.title': 'Schedule',
    'dlg.routinesHub.title': 'Schedules',
    'dlg.package.title': 'Share or import team',
    'dlg.topic.newTitle': 'New topic',
    'dlg.topic.renameTitle': 'Rename topic',
    'dlg.topic.nameLabel': 'Topic name',
    'dlg.topic.namePlaceholder': 'e.g. Launch plan, Weekend trip',
    'dlg.topic.start': 'Start topic',
    'dlg.palette.placeholder': 'Search Bots, sections, schedules, or messages…',
    'dlg.shortcuts.title': 'Keyboard shortcuts',
    'shortcuts.search': 'Search',
    'shortcuts.findInChat': 'Find in chat',
    'shortcuts.createBot': 'Create New Bot',
    'shortcuts.newTopic': 'New topic',
    'shortcuts.newGroup': 'New group chat',
    'shortcuts.toggleSidebar': 'Toggle sidebar',
    'shortcuts.schedules': 'Schedules',
    'shortcuts.toggleDetails': 'Toggle Bot details',
    'shortcuts.settings': 'Settings',
    'shortcuts.prevNextChat': 'Previous / next chat',

    // Auth unlock gate
    'auth.title': 'Unlock GravityBot Studio',
    'auth.subtitle': 'Enter your Studio access token to unlock this browser.',
    'auth.tokenLabel': 'Access token',
    'auth.tokenPlaceholder': 'Access token…',
    'auth.unlock': 'Unlock',

    // Settings dialog
    'settings.ariaCategories': 'Settings categories',
    'settings.nav.general': 'General',
    'settings.nav.safety': 'Safety',
    'settings.nav.knowledge': 'Knowledge',
    'settings.nav.advanced': 'Advanced',
    'settings.appearance': 'Appearance',
    'settings.theme': 'Theme',
    'settings.theme.system': 'Follow System',
    'settings.theme.light': 'Light',
    'settings.theme.dark': 'Dark',
    'settings.language': 'Language',
    'settings.language.sub': 'Studio interface language',
    'settings.language.auto': 'Auto ({lang})',
    'settings.chatAndSchedules': 'Chat & Schedules',
    'settings.sendWithMeta': 'Send with ⌘↵',
    'settings.sendWithMetaSub': 'Press ⌘↵ to send your message. Enter starts a new line.',
    'settings.timezone': 'Time zone',
    'settings.timezoneSub': 'Used for scheduled check-ins',
    'settings.timezoneAuto': 'Auto ({tz})',
    'settings.shortcuts': 'Shortcuts',
    'settings.keyboardShortcuts': 'Keyboard shortcuts',
    'settings.session': 'Session',
    'settings.browserSession': 'Browser session',
    'settings.browserSessionSub': 'Saved on this browser via persistent session cookie',
    'settings.approvals': 'Approvals',
    'settings.autoReview': 'Ask before risky actions',
    'settings.autoReviewSub': 'Pause before deleting files, pushing code, or sending messages outside.',
    'settings.customRules': 'Custom safety rules ({count})',
    'settings.ruleAllowPrefix': 'Allow: ',
    'settings.ruleAskPrefix': 'Ask: ',
    'settings.customRulesEmpty': 'Or just tell any Bot "always ask before X".',
    'settings.ruleDescLabel': 'Rule description',
    'settings.ruleDescPlaceholder': 'e.g. send email, deploy',
    'settings.ruleActionLabel': 'Rule action',
    'settings.ruleAction.ask': 'Ask',
    'settings.ruleAction.allow': 'Allow',
    'settings.recentSafetyChecks': 'Recent safety checks',
    'settings.sharedAcrossBots': 'Shared across all Bots ({count})',
    'settings.sharedEmpty': 'Facts saved here are remembered by every Bot.',
    'settings.sharedLabel': 'Shared preference',
    'settings.sharedPlaceholder': 'e.g. Keep summaries short and clear',
    'settings.everyBotRules': 'Standing guidelines for every Bot',
    'settings.everyBotRulesPlaceholder': 'Optional guidelines every Bot should follow…',
    'settings.saveGuidelines': 'Save guidelines',
    'settings.interface': 'Interface',
    'settings.advancedMode': 'Advanced mode',
    'settings.advancedModeSub': 'Show model picker in composer, prompt size & version history',
    'settings.teamAndAutomation': 'Team & Automation',
    'settings.schedulesSub': 'View and manage recurring Bot check-ins',
    'settings.shareImportTitle': 'Share or import team (.md)',
    'settings.shareImportSub': 'Export your Bots as a Markdown playbook or import one',

    // Connectors menu
    'connectors.cliConnected': 'Connected · CLI',
    'connectors.cliSignIn': 'Sign in via Antigravity',
    'connectors.mcpConnected': 'Connected · MCP',
    'connectors.mcpDisabled': 'Disabled · MCP',
    'connectors.refreshTitle': 'Refresh connectors',
    'connectors.note': 'Antigravity connectors work for every Bot, including Chat only.',
    'connectors.empty':
      'No Antigravity connectors connected yet. Connect Gmail, Calendar, or MCP servers in Antigravity and they appear here automatically.',
    'connectors.needsSignInHeading': 'Installed · Needs sign-in',
    'connectors.refreshFailed': 'Could not refresh connectors',

    // Chat menus & interactive cards
    'chat.menu.computerFiles': 'Computer & files',
    'chat.menu.backTo': 'Back to {name}',
    'chat.menu.pinToTop': 'Pin to top',
    'chat.menu.groupDetails': 'Group details',
    'chat.menu.botDetails': 'Bot details',
    'chat.menu.hideSidebar': 'Hide sidebar',
    'chat.menu.clearMessages': 'Clear messages',
    'chat.menu.deleteTopic': 'Delete topic',
    'chat.tools.scheduleCheckIn': 'Schedule check-in',
    'chat.tools.worksOnHeading': 'Works on (this chat)',
    'chat.tools.followBot': 'Follow {name} ({mode})',
    'chat.tools.enableComputerFirst': "Turn on this Bot's computer first",
    'chat.tools.savedSkillsHeading': 'Saved skills',
    'chat.tools.mentionHint': 'Type @ to mention another Bot',
    'card.approval.alwaysAllowed': 'Always allowed',
    'card.approval.allowed': 'Allowed',
    'card.approval.notAllowed': 'Not allowed',
    'card.approval.expired': 'Expired',
    'card.approval.allowOnce': 'Allow once',
    'card.approval.alwaysAllow': 'Always allow',
    'card.approval.dontAllow': "Don't allow",
    'card.approval.alwaysAllowNext': 'Always allow next time',
    'card.approval.savedPrefix': 'Saved to safety rules — ',
    'card.approval.manage': 'manage',
    'card.receipt.updated': 'Updated',
    'card.receipt.view': 'View',
    'card.receipt.undone': 'Undone',
    'card.receipt.undo': 'Undo',
    'card.takeover.waiting': 'Waiting for you',
    'card.takeover.dismissed': 'Dismissed',
    'card.takeover.completed': 'Completed',
    'card.takeover.signInNeeded': 'Sign in needed',
    'card.takeover.openControl': 'Open & take control',
    'card.takeover.doneContinue': 'Done — Continue',
    'card.takeover.dismiss': 'Dismiss',
    'card.question.quick': 'Quick question',
    'card.question.botHasQuestion': '{name} has a question',
    'card.question.answered': 'Answered',
    'card.question.placeholder': 'Or type your answer…',
    'card.question.customAria': 'Custom answer',
    'card.question.reply': 'Reply',
    'card.question.youAnswered': 'You answered:',

    // Bot & Group drawer
    'drawer.changeIconColor': 'Change icon & color',
    'drawer.changeIconColorAria': "Change {name}'s icon and color",
    'drawer.tab.overview': 'Overview',
    'drawer.tab.computer': 'Computer',
    'drawer.tab.memory': 'Memory',
    'drawer.tab.library': 'Library',
    'drawer.workingAria': 'Working',
    'drawer.addSchedule': '+ Add',
    'drawer.enableItemAria': 'Enable {name}',
    'drawer.noSchedulesYet': 'No schedules yet',
    'drawer.makeAutomatic': 'Make this automatic?',
    'drawer.setUp': 'Set up',
    'drawer.notNow': 'Not now',
    'drawer.instructions': 'Instructions',
    'drawer.instructionsEmpty': 'Tell {name} what to do in chat, or tap here to edit.',
    'drawer.preferences': 'Preferences',
    'drawer.pinBotAria': 'Pin Bot',
    'drawer.notifications': 'Notifications',
    'drawer.duplicate': 'Duplicate',
    'drawer.share': 'Share',
    'drawer.reset': 'Reset',
    'drawer.groupSettings': 'Group settings',
    'drawer.pinned': 'Pinned',
    'drawer.pinGroupAria': 'Pin group',
    'drawer.whoReplies': 'Who replies',
    'drawer.mode.everyone': 'Everyone',
    'drawer.mode.smart': 'Best match',
    'drawer.mode.lead': 'Lead only',
    'drawer.mode.mentions': '@Mentions',
    'drawer.lead': 'Lead',
    'drawer.section': 'Section',
    'drawer.members': 'Members',
    'drawer.leadSuffix': ' · Lead',
    'drawer.pausedSuffix': ' (Paused)',

    // Toasts
    'toast.languageUpdated': 'Language updated',
    'toast.timezoneUpdated': 'Time zone updated',
    'toast.sendWithMetaOn': 'Send with ⌘↵ enabled',
    'toast.sendWithEnterOn': 'Send with Enter enabled',
    'toast.advancedModeOn': 'Advanced mode on',
    'toast.simpleModeOn': 'Simple mode on',
    'toast.pinned': 'Pinned to top',
    'toast.unpinned': 'Unpinned',
    'toast.sectionUpdated': 'Section updated',
    'toast.guidelinesSaved': 'Guidelines saved'
  },

  ru: {
    // Common
    'common.cancel': 'Отмена',
    'common.save': 'Сохранить',
    'common.create': 'Создать',
    'common.delete': 'Удалить',
    'common.remove': 'Убрать',
    'common.close': 'Закрыть',
    'common.add': 'Добавить',
    'common.open': 'Открыть',
    'common.edit': 'Изменить',
    'common.rename': 'Переименовать',
    'common.show': 'Показать',
    'common.hide': 'Скрыть',
    'common.pin': 'Закрепить',
    'common.unpin': 'Открепить',
    'common.pause': 'Пауза',
    'common.resume': 'Продолжить',
    'common.enable': 'Включить',
    'common.disable': 'Отключить',
    'common.connected': 'Подключено',
    'common.disabled': 'Отключено',
    'common.signIn': 'Войти',
    'common.signOut': 'Выйти',
    'common.copy': 'Копировать',
    'common.copied': 'Скопировано',
    'common.copyFailed': 'Не удалось скопировать',
    'common.confirm': 'Подтверждение',
    'common.none': 'Нет',
    'common.default': 'По умолчанию',
    'common.watch': 'Смотреть',
    'common.latest': 'Вниз',
    'common.send': 'Отправить',
    'common.stop': 'Остановить',
    'common.search': 'Поиск',
    'common.options': 'Действия',
    'common.bots': 'Боты',
    'common.groups': 'Группы',
    'common.hidden': 'Скрытые',
    'common.schedules': 'Расписания',
    'common.settings': 'Настройки',
    'common.connectors': 'Коннекторы',
    'common.requestFailed': 'Ошибка запроса ({status})',

    // Plural forms (ru: one / few / many)
    'plural.bot.one': '{count} бот',
    'plural.bot.few': '{count} бота',
    'plural.bot.many': '{count} ботов',
    'plural.unread.one': '{count} непрочитанное сообщение',
    'plural.unread.few': '{count} непрочитанных сообщения',
    'plural.unread.many': '{count} непрочитанных сообщений',
    'plural.line.one': '{count} строка',
    'plural.line.few': '{count} строки',
    'plural.line.many': '{count} строк',

    // Time & dates
    'time.now': 'сейчас',
    'time.minutesShort': '{count}м',
    'time.today': 'Сегодня',
    'time.todayAt': 'Сегодня {time}',
    'time.yesterday': 'Вчера',
    'time.yesterdayAt': 'Вчера {time}',
    'time.lessThanSec': '<1с',
    'time.secShort': '{s}с',
    'time.minSecShort': '{m}м {s}с',

    // Sidebar & navigation
    'sidebar.ariaBots': 'Боты',
    'sidebar.ariaConversations': 'Беседы',
    'sidebar.searchTitle': 'Поиск (⌘K)',
    'sidebar.searchAria': 'Поиск ботов и сообщений',
    'sidebar.createBotTitle': 'Создать нового бота (⌘N)',
    'sidebar.createBot': 'Создать бота',
    'sidebar.templates': 'Шаблоны ботов',
    'sidebar.settingsTitle': 'Настройки (⌘,)',
    'sidebar.connectorsTitle': 'Коннекторы Antigravity',
    'sidebar.connectorsConnectedTitle': 'Коннекторы (подключено: {count})',
    'sidebar.connectorsConnectedAria': 'Коннекторы, подключено: {count}',
    'sidebar.empty': 'Ботов пока нет.<br/>Нажмите <strong>+</strong>, чтобы создать первого.',
    'sidebar.pinnedAbove': 'Закреплено выше',
    'sidebar.dragBotsHere': 'Перетащите ботов сюда',
    'sidebar.newBotInSection': 'Новый бот в «{name}»',
    'sidebar.sectionOptions': 'Настройки раздела',
    'sidebar.sectionOptionsFor': 'Настройки раздела «{name}»',
    'sidebar.newGroupTitle': 'Новый групповой чат (⇧⌘N)',
    'sidebar.newGroup': 'Новый групповой чат',
    'sidebar.topicOptions': 'Настройки темы',
    'sidebar.optionsFor': 'Действия для «{name}»',
    'sidebar.renameAria': 'Переименовать «{name}»',
    'sidebar.needsAttention': 'Требует вашего внимания',
    'sidebar.unreadAria': 'Непрочитано: {count}',

    // Preview / status
    'status.needsOk': 'Ждёт подтверждения',
    'status.askedQuestion': 'Задал вопрос',
    'status.scheduleNeedsInput': 'Расписанию нужен ответ',
    'status.working': 'Работает…',
    'status.draft': 'Черновик: {text}',
    'status.taskUpdate': 'Обновление задачи',
    'status.sayHi': 'Напишите, чтобы начать',

    // Empty welcome screen
    'empty.title': 'Создайте первого бота',
    'empty.subtitle': 'Выберите готовый шаблон для быстрого старта или создайте своего бота и объясните ему задачу в чате.',
    'empty.createBot': 'Создать бота',
    'empty.templates': 'Шаблоны ботов',

    // Chat header & find bar & composer
    'chat.showSidebarTitle': 'Показать боковую панель (⌘B)',
    'chat.showSidebarAria': 'Показать боковую панель',
    'chat.allBots': 'Все боты',
    'chat.backToBots': 'Назад к ботам',
    'chat.botDetailsTitle': 'О боте (⌘⇧I)',
    'chat.botDetailsAria': 'Детали бота',
    'chat.options': 'Настройки чата',
    'chat.findAria': 'Поиск в беседе',
    'chat.findLabel': 'Поиск в чате',
    'chat.findPlaceholder': 'Поиск в чате…',
    'chat.prevMatch': 'Предыдущее совпадение',
    'chat.nextMatch': 'Следующее совпадение',
    'chat.closeFindTitle': 'Закрыть (Esc)',
    'chat.closeFindAria': 'Закрыть панель поиска',
    'chat.toolsTitle': 'Добавить тему, навык или расписание',
    'chat.toolsAria': 'Инструменты чата',
    'chat.messageLabel': 'Сообщение',
    'chat.messagePlaceholder': 'Сообщение…',
    'chat.modelTitle': 'Модель',
    'chat.modelAria': 'Выбрать модель',
    'chat.stopRunAria': 'Остановить текущий запуск',
    'chat.sendMessageAria': 'Отправить сообщение',
    'chat.resizeDrawerAria': 'Изменить ширину панели деталей бота',
    'chat.closePanelAria': 'Закрыть панель',

    // Dialog: Create / Edit Bot
    'dlg.bot.createTitle': 'Создать бота',
    'dlg.bot.editTitle': 'Редактировать: {name}',
    'dlg.bot.nameLabel': 'Имя бота',
    'dlg.bot.namePlaceholder': 'Назовите бота',
    'dlg.bot.roleLabel': 'Роль',
    'dlg.bot.rolePlaceholder': 'Роль (необязательно, например: Руководитель)',
    'dlg.bot.iconAria': 'Иконка бота',
    'dlg.bot.colorAria': 'Цвет бота',
    'dlg.bot.colorChoiceAria': 'Цвет: {color}',
    'dlg.bot.detailsLabel': 'Подробности (необязательно)',
    'dlg.bot.detailsPlaceholder': 'Подробности (необязательно — или просто объясните боту задачу в чате)',

    // Dialog: Templates
    'dlg.templates.title': 'Шаблоны ботов',
    'dlg.templates.empty': 'Шаблонов ботов пока нет.',
    'dlg.templates.subtitle': 'Начните с готового шаблона бота, а затем настройте его в чате под себя.',
    'dlg.templates.optionalSchedule': 'Есть расписание',
    'dlg.templates.ready': 'готов',

    // Dialog: Section
    'dlg.section.newTitle': 'Новый раздел',
    'dlg.section.editTitle': 'Редактировать раздел',
    'dlg.section.nameLabel': 'Название раздела',
    'dlg.section.namePlaceholder': 'Название раздела (например: Разработка, Личное)',
    'dlg.section.optionalSummary': 'Общие инструкции и лидер (необязательно)',
    'dlg.section.sharedContext': 'Общий контекст',
    'dlg.section.sharedContextPlaceholder': 'Общие заметки для всех ботов в этом разделе…',
    'dlg.section.leadBot': 'Главный бот',
    'dlg.section.noLead': 'Без главного бота',

    // Dialog: Group
    'dlg.group.title': 'Новый групповой чат',
    'dlg.group.hint': 'Выберите от 2 до 6 ботов для совместной работы.',
    'dlg.group.nameLabel': 'Название группы',
    'dlg.group.namePlaceholder': 'Название группы (необязательно)',
    'dlg.group.create': 'Создать группу',

    // Dialog: Routine / Schedules / Package / Topic / Palette / Shortcuts
    'dlg.routine.title': 'Расписание',
    'dlg.routinesHub.title': 'Расписания',
    'dlg.package.title': 'Экспорт и импорт команды',
    'dlg.topic.newTitle': 'Новая тема',
    'dlg.topic.renameTitle': 'Переименовать тему',
    'dlg.topic.nameLabel': 'Название темы',
    'dlg.topic.namePlaceholder': 'Например: План запуска, Поездка на выходные',
    'dlg.topic.start': 'Начать тему',
    'dlg.palette.placeholder': 'Поиск ботов, разделов, расписаний или сообщений…',
    'dlg.shortcuts.title': 'Горячие клавиши',
    'shortcuts.search': 'Поиск',
    'shortcuts.findInChat': 'Поиск в чате',
    'shortcuts.createBot': 'Создать бота',
    'shortcuts.newTopic': 'Новая тема',
    'shortcuts.newGroup': 'Новый групповой чат',
    'shortcuts.toggleSidebar': 'Показать/скрыть боковую панель',
    'shortcuts.schedules': 'Расписания',
    'shortcuts.toggleDetails': 'Показать/скрыть детали бота',
    'shortcuts.settings': 'Настройки',
    'shortcuts.prevNextChat': 'Предыдущий / следующий чат',

    // Auth unlock gate
    'auth.title': 'Разблокировать GravityBot Studio',
    'auth.subtitle': 'Введите токен доступа Studio, чтобы разблокировать этот браузер.',
    'auth.tokenLabel': 'Токен доступа',
    'auth.tokenPlaceholder': 'Токен доступа…',
    'auth.unlock': 'Разблокировать',

    // Settings dialog
    'settings.ariaCategories': 'Разделы настроек',
    'settings.nav.general': 'Общие',
    'settings.nav.safety': 'Безопасность',
    'settings.nav.knowledge': 'Знания',
    'settings.nav.advanced': 'Расширенные',
    'settings.appearance': 'Оформление',
    'settings.theme': 'Тема',
    'settings.theme.system': 'Как в системе',
    'settings.theme.light': 'Светлая',
    'settings.theme.dark': 'Тёмная',
    'settings.language': 'Язык',
    'settings.language.sub': 'Язык интерфейса Studio',
    'settings.language.auto': 'Авто ({lang})',
    'settings.chatAndSchedules': 'Чат и расписания',
    'settings.sendWithMeta': 'Отправка по ⌘↵',
    'settings.sendWithMetaSub': 'Нажмите ⌘↵ для отправки сообщения. Enter переносит строку.',
    'settings.timezone': 'Часовой пояс',
    'settings.timezoneSub': 'Используется для запланированных запусков',
    'settings.timezoneAuto': 'Авто ({tz})',
    'settings.shortcuts': 'Горячие клавиши',
    'settings.keyboardShortcuts': 'Сочетания клавиш',
    'settings.session': 'Сессия',
    'settings.browserSession': 'Сессия браузера',
    'settings.browserSessionSub': 'Сохранена в этом браузере через постоянную cookie-сессию',
    'settings.approvals': 'Подтверждения',
    'settings.autoReview': 'Спрашивать перед рискованными действиями',
    'settings.autoReviewSub': 'Запрашивать подтверждение перед удалением файлов, пушем кода или отправкой внешних сообщений.',
    'settings.customRules': 'Свои правила безопасности ({count})',
    'settings.ruleAllowPrefix': 'Разрешить: ',
    'settings.ruleAskPrefix': 'Спрашивать: ',
    'settings.customRulesEmpty': 'Или просто скажите любому боту: «всегда спрашивай перед X».',
    'settings.ruleDescLabel': 'Описание правила',
    'settings.ruleDescPlaceholder': 'Например: отправка почты, деплой',
    'settings.ruleActionLabel': 'Действие правила',
    'settings.ruleAction.ask': 'Спрашивать',
    'settings.ruleAction.allow': 'Разрешить',
    'settings.recentSafetyChecks': 'Недавние проверки безопасности',
    'settings.sharedAcrossBots': 'Общие знания всех ботов ({count})',
    'settings.sharedEmpty': 'Факты, сохранённые здесь, помнит каждый бот.',
    'settings.sharedLabel': 'Общее предпочтение',
    'settings.sharedPlaceholder': 'Например: Пиши сводки кратко и по делу',
    'settings.everyBotRules': 'Общие правила для каждого бота',
    'settings.everyBotRulesPlaceholder': 'Необязательные правила, которым должен следовать каждый бот…',
    'settings.saveGuidelines': 'Сохранить правила',
    'settings.interface': 'Интерфейс',
    'settings.advancedMode': 'Расширенный режим',
    'settings.advancedModeSub': 'Выбор модели в поле ввода, размер промпта и история версий',
    'settings.teamAndAutomation': 'Команда и автоматизация',
    'settings.schedulesSub': 'Просмотр и управление регулярными проверками ботов',
    'settings.shareImportTitle': 'Экспорт и импорт команды (.md)',
    'settings.shareImportSub': 'Экспортируйте ботов в Markdown-плейбук или импортируйте готовый',

    // Connectors menu
    'connectors.cliConnected': 'Подключено · CLI',
    'connectors.cliSignIn': 'Войти через Antigravity',
    'connectors.mcpConnected': 'Подключено · MCP',
    'connectors.mcpDisabled': 'Отключено · MCP',
    'connectors.refreshTitle': 'Обновить коннекторы',
    'connectors.note': 'Коннекторы Antigravity работают для всех ботов, включая режим «Только чат».',
    'connectors.empty':
      'Коннекторы Antigravity ещё не подключены. Подключите Gmail, Calendar или MCP-серверы в Antigravity — они появятся здесь автоматически.',
    'connectors.needsSignInHeading': 'Установлено · Требуется вход',
    'connectors.refreshFailed': 'Не удалось обновить коннекторы',

    // Chat menus & interactive cards
    'chat.menu.computerFiles': 'Компьютер и файлы',
    'chat.menu.backTo': 'Назад к {name}',
    'chat.menu.pinToTop': 'Закрепить наверху',
    'chat.menu.groupDetails': 'О группе',
    'chat.menu.botDetails': 'О боте',
    'chat.menu.hideSidebar': 'Скрыть боковую панель',
    'chat.menu.clearMessages': 'Очистить сообщения',
    'chat.menu.deleteTopic': 'Удалить тему',
    'chat.tools.scheduleCheckIn': 'Запланировать запуск',
    'chat.tools.worksOnHeading': 'Среда работы (этот чат)',
    'chat.tools.followBot': 'Как у {name} ({mode})',
    'chat.tools.enableComputerFirst': 'Сначала включите компьютер этого бота',
    'chat.tools.savedSkillsHeading': 'Сохранённые навыки',
    'chat.tools.mentionHint': 'Введите @, чтобы упомянуть другого бота',
    'card.approval.alwaysAllowed': 'Всегда разрешено',
    'card.approval.allowed': 'Разрешено',
    'card.approval.notAllowed': 'Запрещено',
    'card.approval.expired': 'Истекло',
    'card.approval.allowOnce': 'Разрешить один раз',
    'card.approval.alwaysAllow': 'Всегда разрешать',
    'card.approval.dontAllow': 'Запретить',
    'card.approval.alwaysAllowNext': 'Всегда разрешать в будущем',
    'card.approval.savedPrefix': 'Сохранено в правилах безопасности — ',
    'card.approval.manage': 'настроить',
    'card.receipt.updated': 'Обновлено',
    'card.receipt.view': 'Открыть',
    'card.receipt.undone': 'Отменено',
    'card.receipt.undo': 'Отменить',
    'card.takeover.waiting': 'Ждёт вас',
    'card.takeover.dismissed': 'Отклонено',
    'card.takeover.completed': 'Готово',
    'card.takeover.signInNeeded': 'Требуется вход',
    'card.takeover.openControl': 'Открыть и перехватить управление',
    'card.takeover.doneContinue': 'Готово — продолжить',
    'card.takeover.dismiss': 'Закрыть',
    'card.question.quick': 'Быстрый вопрос',
    'card.question.botHasQuestion': 'У {name} есть вопрос',
    'card.question.answered': 'Отвечено',
    'card.question.placeholder': 'Или введите свой ответ…',
    'card.question.customAria': 'Свой ответ',
    'card.question.reply': 'Ответить',
    'card.question.youAnswered': 'Ваш ответ:',

    // Bot & Group drawer
    'drawer.changeIconColor': 'Изменить иконку и цвет',
    'drawer.changeIconColorAria': 'Изменить иконку и цвет бота {name}',
    'drawer.tab.overview': 'Обзор',
    'drawer.tab.computer': 'Компьютер',
    'drawer.tab.memory': 'Память',
    'drawer.tab.library': 'Библиотека',
    'drawer.workingAria': 'Работает',
    'drawer.addSchedule': '+ Добавить',
    'drawer.enableItemAria': 'Включить «{name}»',
    'drawer.noSchedulesYet': 'Расписаний пока нет',
    'drawer.makeAutomatic': 'Сделать это автоматическим?',
    'drawer.setUp': 'Настроить',
    'drawer.notNow': 'Не сейчас',
    'drawer.instructions': 'Инструкции',
    'drawer.instructionsEmpty': 'Объясните {name} задачу в чате или нажмите здесь, чтобы отредактировать.',
    'drawer.preferences': 'Параметры',
    'drawer.pinBotAria': 'Закрепить бота',
    'drawer.notifications': 'Уведомления',
    'drawer.duplicate': 'Дублировать',
    'drawer.share': 'Поделиться',
    'drawer.reset': 'Сбросить',
    'drawer.groupSettings': 'Настройки группы',
    'drawer.pinned': 'Закреплено',
    'drawer.pinGroupAria': 'Закрепить группу',
    'drawer.whoReplies': 'Кто отвечает',
    'drawer.mode.everyone': 'Все',
    'drawer.mode.smart': 'Наиболее подходящий',
    'drawer.mode.lead': 'Только главный бот',
    'drawer.mode.mentions': 'По @упоминаниям',
    'drawer.lead': 'Главный бот',
    'drawer.section': 'Раздел',
    'drawer.members': 'Участники',
    'drawer.leadSuffix': ' · Главный',
    'drawer.pausedSuffix': ' (Пауза)',

    // Toasts
    'toast.languageUpdated': 'Язык обновлён',
    'toast.timezoneUpdated': 'Часовой пояс обновлён',
    'toast.sendWithMetaOn': 'Отправка по ⌘↵ включена',
    'toast.sendWithEnterOn': 'Отправка по Enter включена',
    'toast.advancedModeOn': 'Расширенный режим включён',
    'toast.simpleModeOn': 'Простой режим включён',
    'toast.pinned': 'Закреплено наверху',
    'toast.unpinned': 'Откреплено',
    'toast.sectionUpdated': 'Раздел обновлён',
    'toast.guidelinesSaved': 'Правила сохранены'
  }
};

function detectBrowserLanguage() {
  try {
    const raw =
      (Array.isArray(navigator?.languages) && navigator.languages[0]) ||
      navigator?.language ||
      'en';
    const base = String(raw || 'en')
      .toLowerCase()
      .split(/[-_]/)[0];
    return SUPPORTED_LANGUAGES.includes(base) ? base : 'en';
  } catch {
    return 'en';
  }
}

function resolveLanguage(pref) {
  const normalized = String(pref || 'auto')
    .trim()
    .toLowerCase();
  if (SUPPORTED_LANGUAGES.includes(normalized)) return normalized;
  return detectBrowserLanguage();
}

let activeLanguagePref = 'auto';
let activeLanguage = 'en';

try {
  const stored = JSON.parse(localStorage.getItem('gb4:language') || 'null');
  if (stored === 'auto' || SUPPORTED_LANGUAGES.includes(stored)) {
    activeLanguagePref = stored;
  }
} catch {
  // ignore storage errors
}
activeLanguage = resolveLanguage(activeLanguagePref);

function getLanguagePref() {
  return activeLanguagePref;
}

function getLanguage() {
  return activeLanguage;
}

function getLocale() {
  return LANGUAGE_META[activeLanguage]?.locale || 'en-US';
}

function getLanguageNativeName(code) {
  return LANGUAGE_META[code]?.nativeName || String(code || 'en').toUpperCase();
}

function setLanguage(pref) {
  const nextPref = pref === 'auto' || SUPPORTED_LANGUAGES.includes(pref) ? pref : 'auto';
  const nextLang = resolveLanguage(nextPref);
  const changed = nextPref !== activeLanguagePref || nextLang !== activeLanguage;
  activeLanguagePref = nextPref;
  activeLanguage = nextLang;
  try {
    localStorage.setItem('gb4:language', JSON.stringify(nextPref));
  } catch {
    // ignore storage errors
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = activeLanguage;
  }
  if (changed && typeof document !== 'undefined') {
    applyI18nToDom(document);
  }
  return activeLanguage;
}

function interpolateMessage(template, vars) {
  if (!vars || typeof vars !== 'object') return template;
  return String(template).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
  );
}

function t(key, vars) {
  const dict = I18N_MESSAGES[activeLanguage] || I18N_MESSAGES.en;
  const raw =
    Object.prototype.hasOwnProperty.call(dict, key)
      ? dict[key]
      : Object.prototype.hasOwnProperty.call(I18N_MESSAGES.en, key)
        ? I18N_MESSAGES.en[key]
        : key;
  return interpolateMessage(raw, vars);
}

function pluralCategory(count, lang = activeLanguage) {
  const n = Math.abs(Number(count) || 0);
  if (lang === 'ru') {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'one';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
    return 'many';
  }
  return n === 1 ? 'one' : 'other';
}

function tPlural(baseKey, count, vars = {}) {
  const cat = pluralCategory(count, activeLanguage);
  const dict = I18N_MESSAGES[activeLanguage] || I18N_MESSAGES.en;
  const exactKey = `${baseKey}.${cat}`;
  if (Object.prototype.hasOwnProperty.call(dict, exactKey)) {
    return interpolateMessage(dict[exactKey], { count, ...vars });
  }
  const fallbackCat = pluralCategory(count, 'en');
  const fallbackKey = `${baseKey}.${fallbackCat}`;
  return t(fallbackKey, { count, ...vars });
}

function applyI18nToDom(root = document) {
  if (!root?.querySelectorAll) return;
  for (const el of root.querySelectorAll('[data-i18n]')) {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  }
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) {
    const key = el.getAttribute('data-i18n-placeholder');
    if (key) el.setAttribute('placeholder', t(key));
  }
  for (const el of root.querySelectorAll('[data-i18n-title]')) {
    const key = el.getAttribute('data-i18n-title');
    if (key) el.setAttribute('title', t(key));
  }
  for (const el of root.querySelectorAll('[data-i18n-aria]')) {
    const key = el.getAttribute('data-i18n-aria');
    if (key) el.setAttribute('aria-label', t(key));
  }
}
