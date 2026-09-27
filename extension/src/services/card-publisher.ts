import { asbError } from '@project/common/util/log';
import { humanReadableTime } from '@project/common/util';
import type {
    CardExportedMessage,
    CardModel,
    CardSavedMessage,
    CardUpdatedMessage,
    ExtensionToVideoCommand,
    NotifyErrorMessage,
    ShowAnkiUiMessage,
    ShowCardSelectUiMessage,
    ShowFieldGroupingUiMessage,
} from '@project/common';
import { PostMineAction } from '@project/common';
import type { AnkiSettings, SettingsProvider } from '@project/common/settings';
import { ankiSettingsKeys } from '@project/common/settings';
import { v4 as uuidv4 } from 'uuid';
import type { FieldGrouping } from '@project/common/integrations/anki';
import {
    Anki,
    exportCard,
    DuplicateNoteError,
    resolveAutomaticFieldGrouping,
    resolveAutomaticFieldGroupingForNote,
} from '@project/common/integrations/anki';
import type { CopyHistoryRepository } from '@project/common/copy-history';
import { send, sendToTab } from '@project/extension/src/services/messaging';

export class CardPublisher {
    private readonly _settingsProvider: SettingsProvider;
    private readonly _copyHistoryRepository: CopyHistoryRepository;
    bulkExportCancelled = false;

    constructor(settingsProvider: SettingsProvider, copyHistoryRepository: CopyHistoryRepository) {
        this._settingsProvider = settingsProvider;
        this._copyHistoryRepository = copyHistoryRepository;
    }

    async publish(card: CardModel, postMineAction?: PostMineAction, tabId?: number, src?: string, noteId?: number) {
        const id = card.id || uuidv4();
        const savePromise = this._saveCardToRepository(id, card);

        if (tabId === undefined || src === undefined) {
            return;
        }

        try {
            if (postMineAction == PostMineAction.showAnkiDialog) {
                this._showAnkiDialog(card, id, src, tabId);
            } else if (postMineAction == PostMineAction.updateLastCard) {
                await this._updateCard(card, src, tabId, noteId);
            } else if (postMineAction === PostMineAction.showUpdateCardDialog) {
                this._showUpdateCardDialog(card, src, tabId);
            } else if (postMineAction === PostMineAction.exportCard) {
                await this._exportCard(card, id, src, tabId);
            } else if (postMineAction === PostMineAction.none) {
                this._notifySaved(savePromise, card, src, tabId);
            }
        } catch (e) {
            this._notifyError(e, src, tabId);
            throw e;
        }
    }

    async publishBulk(card: CardModel, tabId?: number, src?: string) {
        const id = card.id || uuidv4();
        // (agloo) n.b. this could lead to out-of-order card saves if Anki is taking a while,
        // which matters to users if they plan on reviewing cards in save order. If we get reports of this,
        // consider putting a promise from here into a save queue.
        void this._saveCardToRepository(id, card);

        if (tabId === undefined || src === undefined) {
            return;
        }

        if (this.bulkExportCancelled) {
            return;
        }

        await this._exportCardBulk(card, src, tabId);
    }

    private _notifySaved(savePromise: Promise<any>, card: CardModel, src: string, tabId: number) {
        void savePromise.then((saved: boolean) => {
            if (saved) {
                const cardSavedCommand: ExtensionToVideoCommand<CardSavedMessage> = {
                    sender: 'asbplayer-extension-to-video',
                    message: {
                        ...card,
                        command: 'card-saved',
                        cardName: card.subtitle.text || humanReadableTime(card.mediaTimestamp),
                    },
                    src: src,
                };

                sendToTab(tabId, cardSavedCommand);
            }
        });
    }

    private async _exportCard(card: CardModel, id: string, src: string | undefined, tabId: number) {
        const ankiSettings = (await this._settingsProvider.get(ankiSettingsKeys)) as AnkiSettings;
        let fieldGrouping = undefined;

        if (ankiSettings.fieldGroupingEnabled && card.word) {
            const anki = new Anki(ankiSettings);

            if (ankiSettings.fieldGroupingAutoMerge) {
                fieldGrouping = await resolveAutomaticFieldGrouping(anki, ankiSettings, card.word);
            } else if ((await anki.findFieldGroupingCandidates(card.word)).length > 0) {
                // Let the user decide how to handle the duplicate from the Anki dialog
                this._showAnkiDialog(card, id, src, tabId);
                return;
            }
        }

        const cardName = await exportCard(card, ankiSettings, 'default', undefined, undefined, fieldGrouping);

        const cardExportedCommand: ExtensionToVideoCommand<CardExportedMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                ...card,
                command: 'card-exported',
                cardName: `${cardName}`,
            },
            src,
        };

        sendToTab(tabId, cardExportedCommand);
    }

    private async _exportCardBulk(card: CardModel, src: string | undefined, tabId: number) {
        const ankiSettings = (await this._settingsProvider.get(ankiSettingsKeys)) as AnkiSettings;

        let cardName: string = '';
        try {
            // Bulk exports cannot prompt, so duplicates are only merged when automatic merging is enabled
            const fieldGrouping = await resolveAutomaticFieldGrouping(new Anki(ankiSettings), ankiSettings, card.word);
            cardName = await exportCard(card, ankiSettings, 'default', undefined, undefined, fieldGrouping);
        } catch (e) {
            if (e instanceof DuplicateNoteError) {
                // This shouldn't be reachable right now, since we've allowed duplicate note exports.
                // It's left in because without it we'd halt a bulk export on the first duplicate we
                // find, and duplicates are very easy to encounter on shorter sentences.
                const cardExportedCommand: ExtensionToVideoCommand<CardExportedMessage> = {
                    sender: 'asbplayer-extension-to-video',
                    message: {
                        ...card,
                        command: 'card-exported',
                        cardName: '',
                        isBulkExport: true,
                        skippedDuplicate: true,
                    },
                    src,
                };
                sendToTab(tabId, cardExportedCommand);
                return;
            }
            // If we're in the middle of a bulk export, a failure will hang the app.
            // Signal an error and keep going to avoid this.
            const cardExportedCommand: ExtensionToVideoCommand<CardExportedMessage> = {
                sender: 'asbplayer-extension-to-video',
                message: {
                    ...card,
                    command: 'card-exported',
                    cardName: '',
                    isBulkExport: true,
                    skippedDuplicate: false,
                    exportError: e instanceof Error ? e.message : 'Unknown error',
                },
                src,
            };
            sendToTab(tabId, cardExportedCommand);
            return;
        }

        const cardExportedCommand: ExtensionToVideoCommand<CardExportedMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                ...card,
                command: 'card-exported',
                cardName: `${cardName}`,
                isBulkExport: true,
            },
            src,
        };

        sendToTab(tabId, cardExportedCommand);
        send(cardExportedCommand);
    }

    // Continues an update that was paused to ask the user how to handle a duplicate note
    async updateCardWithFieldGrouping(
        card: CardModel,
        noteId: number,
        fieldGrouping: FieldGrouping | undefined,
        tabId: number,
        src: string
    ) {
        try {
            const ankiSettings = (await this._settingsProvider.get(ankiSettingsKeys)) as AnkiSettings;
            await this._updateCardAndNotify(card, ankiSettings, src, tabId, noteId, fieldGrouping);
        } catch (e) {
            this._notifyError(e, src, tabId);
            throw e;
        }
    }

    private async _updateCard(card: CardModel, src: string | undefined, tabId: number, noteId?: number) {
        const ankiSettings = (await this._settingsProvider.get(ankiSettingsKeys)) as AnkiSettings;
        let fieldGrouping: FieldGrouping | undefined;

        if (ankiSettings.fieldGroupingEnabled) {
            const anki = new Anki(ankiSettings);
            // The note being updated was typically just created by a dictionary extension, so
            // duplicates are looked up from the note's own word field
            const sourceNoteId = noteId ?? (await anki.findLastCreatedNoteId());

            if (sourceNoteId !== undefined) {
                if (ankiSettings.fieldGroupingAutoMerge) {
                    fieldGrouping = await resolveAutomaticFieldGroupingForNote(anki, ankiSettings, sourceNoteId);
                } else {
                    const { word, candidates } = await anki.findFieldGroupingCandidatesForNote(sourceNoteId);

                    if (candidates.length > 0 && src !== undefined) {
                        // Let the user decide from a dialog in the tab; the update continues from the decision
                        const showFieldGroupingUiCommand: ExtensionToVideoCommand<ShowFieldGroupingUiMessage> = {
                            sender: 'asbplayer-extension-to-video',
                            message: {
                                command: 'show-field-grouping-ui',
                                card,
                                noteId: sourceNoteId,
                                word,
                                candidates,
                            },
                            src,
                        };
                        sendToTab(tabId, showFieldGroupingUiCommand);
                        return;
                    }
                }

                noteId = sourceNoteId;
            }
        }

        await this._updateCardAndNotify(card, ankiSettings, src, tabId, noteId, fieldGrouping);
    }

    private async _updateCardAndNotify(
        card: CardModel,
        ankiSettings: AnkiSettings,
        src: string | undefined,
        tabId: number,
        noteId: number | undefined,
        fieldGrouping: FieldGrouping | undefined
    ) {
        const cardName = await exportCard(
            card,
            ankiSettings,
            noteId === undefined ? 'updateLast' : 'updateSpecific',
            undefined,
            noteId,
            fieldGrouping
        );

        const cardUpdatedCommand: ExtensionToVideoCommand<CardUpdatedMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                ...card,
                command: 'card-updated',
                cardName: `${cardName}`,
            },
            src,
        };

        sendToTab(tabId, cardUpdatedCommand);
    }

    private _showAnkiDialog(card: CardModel, id: string, src: string | undefined, tabId: number) {
        const showAnkiUiCommand: ExtensionToVideoCommand<ShowAnkiUiMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                ...card,
                id,
                command: 'show-anki-ui',
            },
            src,
        };

        sendToTab(tabId, showAnkiUiCommand);
    }

    private _showUpdateCardDialog(card: CardModel, src: string | undefined, tabId: number) {
        const showCardSelectUiCommand: ExtensionToVideoCommand<ShowCardSelectUiMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                ...card,
                command: 'show-card-select-ui',
            },
            src,
        };

        sendToTab(tabId, showCardSelectUiCommand);
    }

    private async _saveCardToRepository(id: string, card: CardModel) {
        try {
            await this._copyHistoryRepository.save({
                ...card,
                id,
                timestamp: Date.now(),
            });
            return true;
        } catch (e) {
            asbError('copy-history', e);
            return false;
        }
    }

    private _notifyError(e: unknown, src: string | undefined, tabId: number) {
        let message: string;

        if (e instanceof Error) {
            message = e.message;
        } else if (typeof e === 'string') {
            message = e;
        } else {
            message = String(e);
        }

        const notifyErrorCommand: ExtensionToVideoCommand<NotifyErrorMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                command: 'notify-error',
                message,
            },
            src,
        };
        sendToTab(tabId, notifyErrorCommand);
    }
}
