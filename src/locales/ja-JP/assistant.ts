export default {
  'assistant.action.resumeImpact':
    '設定変更を保存してから、目標レプリカ数を設定します。起動状況は別に表示します。',
  'assistant.action.saveAndResume': '保存して再開',
  'assistant.action.resume': 'デプロイを再開',
  'assistant.action.resumeAccepted':
    'レプリカ数を保存しました。インスタンスの起動を待っています。',
  'assistant.action.resumeFailedAfterSave':
    '設定を保存しました。再開に失敗しました。',
  'assistant.action.image': 'コンテナイメージ',
  'assistant.action.runCommand': '起動コマンド',
  'assistant.action.envValuesChanged': '環境変数の値を変更',
  'assistant.action.parameterFormatUpdated': 'パラメーター行の書式を変更',
  'assistant.progress.stale':
    '稼働中のインスタンスは以前の設定を使用しています。',
  'assistant.settings.contextMessages': 'コンテキストのメッセージ数',
  'assistant.settings.contextMessagesHint':
    '次のリクエストに現在のメッセージ、応答、操作結果を含めて 1～100 件を送信します。ターンやトークンの数とは別に数えます。現在の会話は保持されます。',
  'assistant.settings.saveContextMessages': '上限を保存',
  'assistant.readingData': 'GPUStack のデータを取得中…',
  'assistant.checkingDeployment': 'デプロイを評価中…',
  'assistant.action.saveOnly': '保存のみ',
  'assistant.action.saveAndRestart': '保存して再起動',
  'assistant.action.savedConfiguration':
    '設定を保存しました。稼働中のインスタンスは以前の設定を使い続ける場合があります。',
  'assistant.action.restartFailedAfterSave':
    '設定を保存しました。再起動に失敗しました。',
  'assistant.historicalLog': 'ユーザーが添付したログ',
  'assistant.title': 'AI アシスタント',
  'assistant.welcome':
    'GPU リソースやモデルのデプロイ状況を確認し、デプロイの提案を受けられます。',
  'assistant.prompt': '質問を入力',
  'assistant.send': '送信',
  'assistant.waiting': '回答を待っています…',
  'assistant.sources': '参照元',
  'assistant.chat.error':
    '回答を取得できませんでした。もう一度お試しください。',
  'assistant.deploy.confirm': 'デプロイを確定',
  'assistant.deploy.created': 'モデルのデプロイを作成しました',
  'assistant.deploy.view': 'デプロイの進捗を表示',
  'assistant.deploy.error': 'モデルのデプロイを作成できませんでした。',
  'assistant.settings.model': 'アシスタントモデル',
  'assistant.settings.description':
    '選択内容はアカウントと組織ごとに、このブラウザーに保存されます。',
  'assistant.settings.source': 'モデルの提供元',
  'assistant.settings.deployment': 'デプロイ済みモデル',
  'assistant.settings.provider': 'プロバイダーモデル',
  'assistant.settings.choose': 'モデルを選択',
  'assistant.settings.loadFailed': 'アシスタントモデルを読み込めませんでした。',
  'assistant.settings.unavailable':
    '保存済みのモデルは利用できません。別のモデルを選択してください。',
  'assistant.settings.noDeployments':
    'アクセス可能な専用の推論ルートを持つ、準備済みの LLM がありません。',
  'assistant.settings.noProviders':
    '管理できるプロバイダーに、選択可能な LLM が登録されていません。',
  'assistant.settings.providerHint':
    'ツール呼び出しをテストして、このモデルをアシスタントで使えるか確認してください。',
  'assistant.settings.test': 'ツール呼び出しをテスト',
  'assistant.settings.save': 'モデルを保存',
  'assistant.settings.testPassed': 'モデルが有効なツール呼び出しを返しました。',
  'assistant.settings.testFailed': 'ツール呼び出しのテストに失敗しました。',
  'assistant.settings.saved':
    '保存しました。次のチャットからこのモデルが使われます。',
  'assistant.settings.rounds': 'ツール呼び出しの最大ラウンド数',
  'assistant.settings.roundsHint':
    '上限は 1～12 ラウンドで、既定値は 8 です。ツール呼び出しの一括処理で 1 ラウンドと数え、最終要約は別途生成します。',
  'assistant.settings.saveRounds': 'ラウンド数を保存',
  'assistant.executionSteps': '実行手順を表示',
  'assistant.usageChecks': '用途と実行時の確認項目',
  'assistant.clear': '会話を消去',
  'assistant.stop': '生成を停止',
  'assistant.excerpt': '選択したログを添付しました',
  'assistant.attachLog': '選択したログを添付',
  'assistant.images.upload': '画像をアップロード',
  'assistant.images.attachment': '添付画像',
  'assistant.images.remove': '画像を削除',
  'assistant.images.invalid':
    'PNG、JPEG、WebP、GIF を 1 件 2 MB まで、メッセージごとに 4 件添付できます。',
  'assistant.images.historyLimit':
    '最近の画像が会話の上限を超えました。会話を消去するか、下書きの画像を削除してください。',
  'assistant.notice.tool_budget':
    'ツールのラウンド上限に達しました。未完了の確認がある可能性があります。',
  'assistant.notice.truncated':
    'モデルの出力が途切れました。範囲を絞って続けてください。',
  'assistant.notice.protocol_error':
    'モデルが不完全なツール応答を返しました。再試行してください。',
  'assistant.notice.upstream_error':
    '一部のツール結果の後でモデルが応答しなくなりました。',
  'assistant.action.update_model': 'モデル設定を更新',
  'assistant.action.scale_model': 'レプリカ数を変更',
  'assistant.action.restart_model': 'デプロイを再起動',
  'assistant.action.delete_model': 'デプロイを削除',
  'assistant.action.rollback_model': 'デプロイをロールバック',
  'assistant.action.update_model.impact':
    '設定を確認してください。一部は再起動後に反映されます。',
  'assistant.action.scale_model.impact':
    'GPU の割り当てと処理容量が変わる可能性があります。',
  'assistant.action.restart_model.impact':
    '置き換えが始まるまで実行中のインスタンスが中断されることがあります。',
  'assistant.action.delete_model.impact':
    'デプロイとインスタンスが削除され、サービスが中断されることがあります。',
  'assistant.action.rollback_model.impact':
    '保存済みの版を適用します。再起動が必要な場合があります。',
  'assistant.action.target': '対象',
  'assistant.action.revision': '対象リビジョン',
  'assistant.action.fields': '変更項目',
  'assistant.action.ready': '準備済みレプリカ',
  'assistant.action.pending': '確認待ち',
  'assistant.action.cancelled': 'キャンセル済み',
  'assistant.action.submitted': 'リクエストを受理しました',
  'assistant.action.failed': '操作結果を確認できませんでした',
  'assistant.action.removed': 'モデルは存在しません',
  'assistant.action.outcomeUnavailable':
    '最新結果を取得できません。モデルを再確認してください。',
  'assistant.action.changed':
    'モデルが変更されました。提案を作り直してください。',
  'assistant.action.details': '詳細',
  'assistant.action.refreshOutcome': '結果を確認',
  'assistant.action.confirm': '確認',
  'assistant.action.cancel': 'キャンセル',
  'assistant.confirmationRequired':
    '提案を確認し、カードで確定して適用してください。',
  'assistant.progress.submitted': 'デプロイ要求を送信しました',
  'assistant.progress.superseded': '後続の操作でデプロイが変更されました',
  'assistant.progress.scopeUnknown':
    '新しいインスタンスと元の操作の関連を確認できません。現在のデプロイを確認してください。',
  'assistant.progress.checking': 'デプロイ状態を確認中',
  'assistant.progress.waiting': 'スケジューリング待ち',
  'assistant.progress.downloading': 'モデルをダウンロード中',
  'assistant.progress.starting': 'インスタンスを起動中',
  'assistant.progress.ready': 'デプロイのレプリカは準備済みです',
  'assistant.progress.blocked': 'デプロイがブロックされています',
  'assistant.progress.paused': 'デプロイを一時停止しています',
  'assistant.progress.missing': 'デプロイが見つかりません',
  'assistant.progress.forbidden': 'デプロイ状態にアクセスできません',
  'assistant.progress.unavailable': 'デプロイ状態を確認できません',
  'assistant.progress.replicas': '準備済みレプリカ',
  'assistant.progress.inferenceUnverified': '実際の推論は未検証です。',
  'assistant.progress.observationPaused':
    '自動監視を終了しました。必要に応じて再確認してください。',
  'assistant.progress.checkAgain': '再確認',
  'assistant.progress.downloadUnverified':
    'モデルのダウンロードと必要なキャッシュの可用性は未検証です。',
  'assistant.action.deleting':
    '削除を受理しました。クリーンアップを待機しています。'
};
