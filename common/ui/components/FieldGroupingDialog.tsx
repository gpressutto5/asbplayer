import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import FormControl from '@mui/material/FormControl';
import FormLabel from '@mui/material/FormLabel';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import Checkbox from '@mui/material/Checkbox';
import LabelWithHoverEffect from '@project/common/ui/components/LabelWithHoverEffect';
import type { FieldGrouping, FieldGroupingCandidate } from '@project/common/integrations/anki';
import type { FieldGroupingOrder } from '@project/common/settings';

interface Props {
    open: boolean;
    disabled?: boolean;
    word: string;
    candidates: FieldGroupingCandidate[];
    defaultOrder: FieldGroupingOrder;
    // When defined, the note being merged already exists and the user can choose whether to delete it afterwards
    defaultDeleteDuplicate?: boolean;
    onMerge: (fieldGrouping: FieldGrouping) => void;
    onKeepSeparate: () => void;
    onClose: () => void;
}

// Asks the user what to do when the exported word already exists in a note of the same note type:
// merge the new context into one of the existing notes (Kiku field grouping), or create a separate note.
export default function FieldGroupingDialog({
    open,
    disabled,
    word,
    candidates,
    defaultOrder,
    defaultDeleteDuplicate,
    onMerge,
    onKeepSeparate,
    onClose,
}: Props) {
    const { t } = useTranslation();
    const [targetNoteId, setTargetNoteId] = useState<number>();
    const [order, setOrder] = useState<FieldGroupingOrder>(defaultOrder);
    const [deleteDuplicate, setDeleteDuplicate] = useState<boolean>(defaultDeleteDuplicate ?? true);

    useEffect(() => {
        if (open) {
            // Default to the oldest matching note
            setTargetNoteId(candidates[0]?.noteId);
            setOrder(defaultOrder);
            setDeleteDuplicate(defaultDeleteDuplicate ?? true);
        }
    }, [open, candidates, defaultOrder, defaultDeleteDuplicate]);

    const handleMerge = useCallback(() => {
        if (targetNoteId === undefined) {
            return;
        }

        onMerge(
            defaultDeleteDuplicate === undefined ? { targetNoteId, order } : { targetNoteId, order, deleteDuplicate }
        );
    }, [targetNoteId, order, deleteDuplicate, defaultDeleteDuplicate, onMerge]);

    if (!open) {
        return null;
    }

    return (
        <Dialog open={open} maxWidth="sm" fullWidth onClose={disabled ? undefined : onClose}>
            <Toolbar>
                <Typography variant="h6" sx={{ flexGrow: 1 }}>
                    {t('fieldGroupingDialog.title')}
                </Typography>
                <IconButton edge="end" disabled={disabled} onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </Toolbar>
            <DialogContent>
                <Stack spacing={2}>
                    <Typography variant="body2">
                        {t('fieldGroupingDialog.description', { count: candidates.length, word })}
                    </Typography>
                    <FormControl>
                        <FormLabel component="legend">{t('fieldGroupingDialog.selectTarget')}</FormLabel>
                        <List dense disablePadding sx={{ maxHeight: 240, overflowY: 'auto' }}>
                            {candidates.map((candidate) => (
                                <ListItemButton
                                    key={candidate.noteId}
                                    dense
                                    disabled={disabled}
                                    selected={candidate.noteId === targetNoteId}
                                    onClick={() => setTargetNoteId(candidate.noteId)}
                                >
                                    <Radio
                                        edge="start"
                                        size="small"
                                        tabIndex={-1}
                                        disableRipple
                                        checked={candidate.noteId === targetNoteId}
                                    />
                                    <ListItemText
                                        primary={
                                            candidate.sentence || (
                                                <Typography variant="body2" color="text.disabled" component="span">
                                                    {t('fieldGroupingDialog.noSentence')}
                                                </Typography>
                                            )
                                        }
                                        secondary={[
                                            t('fieldGroupingDialog.noteId', { noteId: candidate.noteId }),
                                            ...candidate.tags,
                                        ].join(' · ')}
                                        slotProps={{
                                            primary: {
                                                sx: {
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis',
                                                    whiteSpace: 'nowrap',
                                                },
                                            },
                                        }}
                                    />
                                </ListItemButton>
                            ))}
                        </List>
                    </FormControl>
                    <FormControl>
                        <FormLabel component="legend">{t('settings.fieldGroupingOrder')}</FormLabel>
                        <RadioGroup
                            row
                            value={order}
                            onChange={(event) => setOrder(event.target.value as FieldGroupingOrder)}
                        >
                            <LabelWithHoverEffect
                                control={<Radio disabled={disabled} />}
                                value="front"
                                label={t('settings.fieldGroupingOrderFront')}
                            />
                            <LabelWithHoverEffect
                                control={<Radio disabled={disabled} />}
                                value="back"
                                label={t('settings.fieldGroupingOrderBack')}
                            />
                        </RadioGroup>
                    </FormControl>
                    {defaultDeleteDuplicate !== undefined && (
                        <LabelWithHoverEffect
                            control={
                                <Checkbox
                                    disabled={disabled}
                                    checked={deleteDuplicate}
                                    onChange={(event) => setDeleteDuplicate(event.target.checked)}
                                />
                            }
                            label={t('settings.fieldGroupingDeleteDuplicate')}
                        />
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button disabled={disabled} onClick={onKeepSeparate}>
                    {t('fieldGroupingDialog.keepSeparate')}
                </Button>
                <Button disabled={disabled || targetNoteId === undefined} onClick={handleMerge}>
                    {t('fieldGroupingDialog.merge')}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
