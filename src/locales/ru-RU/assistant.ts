export default {
  'assistant.action.resumeImpact':
    'Сначала сохраняются изменения конфигурации, затем задаётся целевое число реплик. Ход запуска отображается отдельно.',
  'assistant.action.saveAndResume': 'Сохранить и возобновить',
  'assistant.action.resume': 'Возобновить развёртывание',
  'assistant.action.resumeAccepted':
    'Число реплик сохранено. Ожидается запуск экземпляров.',
  'assistant.action.resumeFailedAfterSave':
    'Конфигурация сохранена. Возобновить работу не удалось.',
  'assistant.action.image': 'Образ контейнера',
  'assistant.action.runCommand': 'Команда запуска',
  'assistant.action.envValuesChanged': 'Значения переменных среды изменены',
  'assistant.action.parameterFormatUpdated': 'Формат строк параметров изменён',
  'assistant.progress.stale':
    'Работающие экземпляры используют прежнюю конфигурацию.',
  'assistant.settings.contextMessages': 'Количество сообщений в контексте',
  'assistant.settings.contextMessagesHint':
    'В следующий запрос включается от 1 до 100 сообщений, включая текущее сообщение, ответы и результаты операций. Подсчитываются сообщения независимо от числа ходов и токенов. Чат сохраняется.',
  'assistant.settings.saveContextMessages': 'Сохранить лимит',
  'assistant.readingData': 'Чтение данных GPUStack…',
  'assistant.checkingDeployment': 'Оценка развёртывания…',
  'assistant.action.saveOnly': 'Только сохранить',
  'assistant.action.saveAndRestart': 'Сохранить и перезапустить',
  'assistant.action.savedConfiguration':
    'Конфигурация сохранена. Работающие экземпляры могут продолжать использовать прежние настройки.',
  'assistant.action.restartFailedAfterSave':
    'Конфигурация сохранена. Не удалось перезапустить.',
  'assistant.historicalLog': 'Журнал, приложенный пользователем',
  'assistant.title': 'ИИ-ассистент',
  'assistant.welcome':
    'Задайте вопрос о ресурсах GPU, состоянии развёртываний или о том, как развернуть модель.',
  'assistant.prompt': 'Введите вопрос',
  'assistant.send': 'Отправить',
  'assistant.waiting': 'Ожидание ответа…',
  'assistant.sources': 'Источники',
  'assistant.chat.error': 'Не удалось получить ответ. Попробуйте ещё раз.',
  'assistant.deploy.confirm': 'Подтвердить развёртывание',
  'assistant.deploy.created': 'Развёртывание модели создано',
  'assistant.deploy.view': 'Открыть ход развёртывания',
  'assistant.deploy.error': 'Не удалось создать развёртывание модели.',
  'assistant.settings.model': 'Модель ассистента',
  'assistant.settings.description':
    'Выбор сохраняется в этом браузере для вашей учётной записи и организации.',
  'assistant.settings.source': 'Источник модели',
  'assistant.settings.deployment': 'Развёрнутая модель',
  'assistant.settings.provider': 'Модель провайдера',
  'assistant.settings.choose': 'Выберите модель',
  'assistant.settings.loadFailed': 'Не удалось загрузить модели ассистента.',
  'assistant.settings.unavailable':
    'Сохранённая модель недоступна. Выберите другую модель.',
  'assistant.settings.noDeployments':
    'Нет готовой LLM с выделенным маршрутом инференса, к которому у вас есть доступ.',
  'assistant.settings.noProviders':
    'У доступных вам для управления провайдеров нет подходящих зарегистрированных LLM.',
  'assistant.settings.providerHint':
    'Проверьте вызов инструментов, чтобы узнать, подходит ли модель для ассистента.',
  'assistant.settings.test': 'Проверить вызов инструмента',
  'assistant.settings.save': 'Сохранить модель',
  'assistant.settings.testPassed':
    'Модель вернула корректный вызов инструмента.',
  'assistant.settings.testFailed': 'Не удалось проверить вызов инструмента.',
  'assistant.settings.saved':
    'Сохранено. В следующем чате будет использоваться эта модель.',
  'assistant.settings.rounds': 'Максимум раундов инструментов',
  'assistant.settings.roundsHint':
    'Допустимо от 1 до 12 раундов, по умолчанию 8. Группа вызовов инструментов считается одним раундом. Итог формируется отдельно.',
  'assistant.settings.saveRounds': 'Сохранить число раундов',
  'assistant.executionSteps': 'Показать шаги выполнения',
  'assistant.usageChecks': 'Назначение и проверки во время выполнения',
  'assistant.clear': 'Очистить диалог',
  'assistant.stop': 'Остановить генерацию',
  'assistant.excerpt': 'Выбранный фрагмент журнала прикреплён',
  'assistant.attachLog': 'Прикрепить выбранный текст журнала',
  'assistant.images.upload': 'Загрузить изображения',
  'assistant.images.attachment': 'Прикреплённое изображение',
  'assistant.images.remove': 'Удалить изображение',
  'assistant.images.invalid':
    'До четырёх PNG, JPEG, WebP или GIF в сообщении, до 2 МБ каждый.',
  'assistant.images.historyLimit':
    'Изображения в последних сообщениях превышают лимит. Очистите диалог или удалите изображение из черновика.',
  'assistant.notice.tool_budget':
    'Лимит раундов исчерпан. Часть проверок могла остаться незавершённой.',
  'assistant.notice.truncated':
    'Ответ модели обрезан. Сузьте запрос и продолжите.',
  'assistant.notice.protocol_error':
    'Модель вернула неполный ответ инструмента. Повторите попытку.',
  'assistant.notice.upstream_error':
    'Модель перестала отвечать после получения некоторых результатов.',
  'assistant.action.update_model': 'Изменить конфигурацию модели',
  'assistant.action.scale_model': 'Изменить число реплик',
  'assistant.action.restart_model': 'Перезапустить развёртывание',
  'assistant.action.delete_model': 'Удалить развёртывание',
  'assistant.action.rollback_model': 'Откатить развёртывание',
  'assistant.action.update_model.impact':
    'Проверьте параметры. Для применения части изменений потребуется перезапуск.',
  'assistant.action.scale_model.impact':
    'Распределение GPU и пропускная способность могут измениться.',
  'assistant.action.restart_model.impact':
    'Работа экземпляров может прерваться до запуска новых.',
  'assistant.action.delete_model.impact':
    'Развёртывание и его экземпляры будут удалены. Возможен перерыв в обслуживании.',
  'assistant.action.rollback_model.impact':
    'Будет применена сохранённая версия. Может потребоваться перезапуск.',
  'assistant.action.target': 'Цель',
  'assistant.action.revision': 'Целевая ревизия',
  'assistant.action.fields': 'Изменённые поля',
  'assistant.action.ready': 'готовых реплик',
  'assistant.action.pending': 'Ожидает подтверждения',
  'assistant.action.cancelled': 'Отменено',
  'assistant.action.submitted': 'Запрос принят',
  'assistant.action.failed': 'Результат операции не подтверждён',
  'assistant.action.removed': 'Модель больше не существует',
  'assistant.action.outcomeUnavailable':
    'Не удалось получить результат. Проверьте модель повторно.',
  'assistant.action.changed': 'Модель изменилась. Запросите новое предложение.',
  'assistant.action.details': 'Подробности',
  'assistant.action.refreshOutcome': 'Проверить результат',
  'assistant.action.confirm': 'Подтвердить',
  'assistant.action.cancel': 'Отмена',
  'assistant.confirmationRequired':
    'Проверьте предложение и подтвердите его в карточке.',
  'assistant.progress.submitted': 'Запрос на развёртывание отправлен',
  'assistant.progress.superseded':
    'Развёртывание было изменено последующей операцией',
  'assistant.progress.scopeUnknown':
    'Не удалось связать новые экземпляры с этой операцией. Откройте текущее развёртывание.',
  'assistant.progress.checking': 'Проверяется состояние развёртывания',
  'assistant.progress.waiting': 'Ожидание планирования',
  'assistant.progress.downloading': 'Модель скачивается',
  'assistant.progress.starting': 'Экземпляры запускаются',
  'assistant.progress.ready': 'Реплики развёртывания готовы',
  'assistant.progress.blocked': 'Развёртывание заблокировано',
  'assistant.progress.paused': 'Развёртывание приостановлено',
  'assistant.progress.missing': 'Развёртывание не найдено',
  'assistant.progress.forbidden': 'Нет доступа к состоянию развёртывания',
  'assistant.progress.unavailable':
    'Не удалось проверить состояние развёртывания',
  'assistant.progress.replicas': 'готовых реплик',
  'assistant.progress.inferenceUnverified': 'Инференс ещё не проверен.',
  'assistant.progress.observationPaused':
    'Автоматическая проверка завершена. Проверьте состояние ещё раз.',
  'assistant.progress.checkAgain': 'Проверить ещё раз',
  'assistant.progress.downloadUnverified':
    'Загрузка модели и наличие нужного кэша не проверены.',
  'assistant.action.deleting': 'Удаление принято. Ожидается завершение очистки.'
};
