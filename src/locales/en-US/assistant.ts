export default {
  'assistant.action.resumeImpact':
    'GPUStack saves any configuration changes first, then sets the target replica count. Startup is observed separately.',
  'assistant.action.saveAndResume': 'Save and resume',
  'assistant.action.resume': 'Resume deployment',
  'assistant.action.resumeAccepted':
    'Replica count saved. Waiting for instances to start.',
  'assistant.action.resumeFailedAfterSave':
    'Configuration saved. Resume failed.',
  'assistant.action.image': 'Container image',
  'assistant.action.runCommand': 'Run command',
  'assistant.action.envValuesChanged': 'Environment values changed',
  'assistant.action.parameterFormatUpdated': 'Parameter rows reformatted',
  'assistant.progress.stale':
    'Running instances are using a previous configuration.',
  'assistant.settings.contextMessages': 'Context messages',
  'assistant.settings.contextMessagesHint':
    'Keep 1–100 messages in the next request, including the current message, assistant replies and operation receipts. This counts messages, regardless of turns or tokens. The chat stays open.',
  'assistant.settings.saveContextMessages': 'Save limit',
  'assistant.readingData': 'Reading GPUStack data…',
  'assistant.checkingDeployment': 'Evaluating deployment…',
  'assistant.action.saveOnly': 'Save only',
  'assistant.action.saveAndRestart': 'Save and restart',
  'assistant.action.savedConfiguration':
    'Configuration saved. Running instances may still use their current configuration.',
  'assistant.action.restartFailedAfterSave':
    'Configuration saved. Restart failed.',
  'assistant.historicalLog': 'User-attached log',
  'assistant.title': 'AI Assistant',
  'assistant.welcome':
    'Ask about your GPUs, model deployments, or how to deploy a model.',
  'assistant.prompt': 'Ask a question',
  'assistant.send': 'Send',
  'assistant.waiting': 'Waiting for a reply…',
  'assistant.sources': 'Sources',
  'assistant.chat.error': 'Could not get a reply. Please try again.',
  'assistant.deploy.confirm': 'Confirm deployment',
  'assistant.deploy.created': 'Model deployment created',
  'assistant.deploy.view': 'View deployment progress',
  'assistant.deploy.error': 'Could not create the model deployment.',
  'assistant.settings.model': 'Assistant model',
  'assistant.settings.description':
    'This choice is saved in this browser for your account and organization.',
  'assistant.settings.source': 'Model source',
  'assistant.settings.deployment': 'Deployed model',
  'assistant.settings.provider': 'Provider model',
  'assistant.settings.choose': 'Choose a model',
  'assistant.settings.loadFailed': 'Could not load assistant models.',
  'assistant.settings.unavailable':
    'The saved model is no longer available. Choose another model.',
  'assistant.settings.noDeployments':
    'No ready LLM has a dedicated inference route you can access.',
  'assistant.settings.noProviders':
    'No eligible LLMs are registered with providers you can manage.',
  'assistant.settings.providerHint':
    'Test tool calling to check whether this model can work with the assistant.',
  'assistant.settings.test': 'Test tool calling',
  'assistant.settings.save': 'Save model',
  'assistant.settings.testPassed': 'The model returned a valid tool call.',
  'assistant.settings.testFailed': 'The tool calling test failed.',
  'assistant.settings.saved': 'Saved. The next chat uses this model.',
  'assistant.settings.rounds': 'Maximum tool rounds',
  'assistant.settings.roundsHint':
    'Set a limit of 1–12 rounds (default: 8). Each batch of tool calls counts as one round. The final summary is separate.',
  'assistant.settings.saveRounds': 'Save tool rounds',
  'assistant.executionSteps': 'View execution steps',
  'assistant.usageChecks': 'Intended use and runtime checks',
  'assistant.clear': 'Clear conversation',
  'assistant.stop': 'Stop generating',
  'assistant.excerpt': 'Selected log excerpt attached',
  'assistant.attachLog': 'Attach selected log text',
  'assistant.images.upload': 'Upload images',
  'assistant.images.attachment': 'Attached image',
  'assistant.images.remove': 'Remove image',
  'assistant.images.invalid':
    'Use up to four PNG, JPEG, WebP or GIF images per message, up to 2 MB each.',
  'assistant.images.historyLimit':
    'Images in recent messages exceed the conversation limit. Clear the conversation or remove a draft image.',
  'assistant.notice.tool_budget':
    'The tool round limit was reached. Some checks may be unfinished.',
  'assistant.notice.truncated':
    'The model response was truncated. Request a smaller portion to continue.',
  'assistant.notice.protocol_error':
    'The model returned an incomplete tool response. Try again.',
  'assistant.notice.upstream_error':
    'The model stopped responding after tools returned results. Some checks may be unfinished.',
  'assistant.action.update_model': 'Update model configuration',
  'assistant.action.scale_model': 'Scale deployment',
  'assistant.action.restart_model': 'Restart deployment',
  'assistant.action.delete_model': 'Delete deployment',
  'assistant.action.rollback_model': 'Roll back deployment',
  'assistant.action.update_model.impact':
    'Review the settings. Some changes take effect after a restart.',
  'assistant.action.scale_model.impact':
    'GPU allocation and serving capacity may change.',
  'assistant.action.restart_model.impact':
    'Running instances may be interrupted while replacements start.',
  'assistant.action.delete_model.impact':
    'The deployment and its instances will be removed. Serving may be interrupted.',
  'assistant.action.rollback_model.impact':
    'The saved revision will become the desired configuration. A restart may be needed.',
  'assistant.action.target': 'Target',
  'assistant.action.revision': 'Target revision',
  'assistant.action.fields': 'Changed fields',
  'assistant.action.ready': 'ready replicas',
  'assistant.action.pending': 'Awaiting confirmation',
  'assistant.action.cancelled': 'Cancelled',
  'assistant.action.submitted': 'Request accepted',
  'assistant.action.failed': 'Action could not be confirmed',
  'assistant.action.removed': 'Model no longer exists',
  'assistant.action.outcomeUnavailable':
    'Could not read the latest result. Check the model again.',
  'assistant.action.changed': 'The model changed. Request a new proposal.',
  'assistant.action.details': 'Details',
  'assistant.action.refreshOutcome': 'Check result',
  'assistant.action.confirm': 'Confirm',
  'assistant.action.cancel': 'Cancel',
  'assistant.confirmationRequired':
    'Review the proposal and confirm it in the card to apply it.',
  'assistant.progress.submitted': 'Deployment request submitted',
  'assistant.progress.superseded': 'A later operation changed this deployment',
  'assistant.progress.scopeUnknown':
    'The replacement instances could not be linked to this operation. See the current deployment.',
  'assistant.progress.checking': 'Checking deployment status',
  'assistant.progress.waiting': 'Waiting for scheduling',
  'assistant.progress.downloading': 'Downloading model',
  'assistant.progress.starting': 'Starting instances',
  'assistant.progress.ready': 'Deployment replicas are ready',
  'assistant.progress.blocked': 'Deployment is blocked',
  'assistant.progress.paused': 'Deployment is paused',
  'assistant.progress.missing': 'Deployment could not be found',
  'assistant.progress.forbidden': 'Deployment status is inaccessible',
  'assistant.progress.unavailable': 'Unable to check deployment status',
  'assistant.progress.replicas': 'ready replicas',
  'assistant.progress.inferenceUnverified': 'Inference has not been verified.',
  'assistant.progress.observationPaused':
    'Automatic observation stopped. Check again for the latest status.',
  'assistant.progress.checkAgain': 'Check again',
  'assistant.progress.downloadUnverified':
    'Model download and required cache availability have not been verified.',
  'assistant.action.deleting': 'Deletion accepted. Waiting for cleanup.'
};
