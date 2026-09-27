import type { Command, FieldGroupingDecisionMessage, Message, VideoToExtensionCommand } from '@project/common';
import type { CardPublisher } from '@project/extension/src/services/card-publisher';

// Receives the user's decision from the in-tab duplicate card grouping dialog and finishes the paused card update
export default class FieldGroupingDecisionHandler {
    private readonly _cardPublisher: CardPublisher;

    constructor(cardPublisher: CardPublisher) {
        this._cardPublisher = cardPublisher;
    }

    get sender() {
        return 'asbplayer-video';
    }

    get command() {
        return 'field-grouping-decision';
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender) {
        const decisionCommand = command as VideoToExtensionCommand<FieldGroupingDecisionMessage>;
        const tabId = sender.tab?.id;

        if (tabId === undefined) {
            return false;
        }

        const { card, noteId, fieldGrouping } = decisionCommand.message;
        void this._cardPublisher.updateCardWithFieldGrouping(card, noteId, fieldGrouping, tabId, decisionCommand.src);
        return false;
    }
}
