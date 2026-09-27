// Kiku-compatible field grouping (https://kiku.youyoumu.my.id/field-grouping.html).
//
// Kiku associates values from different fields that belong to the same context by giving them the
// same `data-group-id` attribute. Text-like values are wrapped in a `<span data-group-id="...">`,
// while pictures carry the attribute directly on the `<img>` element. Kiku orders groups by ID in
// descending order, so a larger ID is displayed first.

import type { FieldGroupingOrder } from '@project/common/settings';

export type FieldGroupingMode = 'text' | 'image';

export interface FieldGroupingCandidate {
    readonly noteId: number;
    readonly modelName: string;
    readonly sentence: string;
    readonly tags: string[];
}

export interface FieldGrouping {
    readonly targetNoteId: number;
    readonly order: FieldGroupingOrder;
    // Only relevant when an existing (source) note is merged into the target: whether to delete the
    // source note after a successful merge. Falls back to the corresponding setting when undefined.
    readonly deleteDuplicate?: boolean;
}

// Anki-managed or stateful tags that should not be copied from a merged duplicate onto the target
export const fieldGroupingSpecialTags = new Set(['leech', 'marked', 'potential_leech']);

// Kiku renders the sentence from this field instead of the sentence field whenever it is non-empty.
// A context without furigana would therefore show no sentence at all, so when one side of a merge has
// no furigana, its plain sentence is grouped into this field instead (Anki's furigana filter passes
// text without readings through unchanged). Kiku's own merge clears the field in that case instead,
// which would lose the existing furigana.
export const kikuSentenceFuriganaField = 'SentenceFurigana';

// Tags to add to the target note when a duplicate is merged into it: the configured export tags plus
// the duplicate's own tags, deduplicated case-insensitively and without Anki's special tags.
export const mergedFieldGroupingTags = (exportTags: string[], sourceNoteTags: string[]): string[] => {
    const result: string[] = [];
    const seen = new Set<string>();

    for (const rawTag of [...exportTags, ...sourceNoteTags]) {
        const tag = (rawTag ?? '').trim();
        const key = tag.toLowerCase();

        if (!tag || seen.has(key) || fieldGroupingSpecialTags.has(key)) {
            continue;
        }

        seen.add(key);
        result.push(tag);
    }

    return result;
};

const dataGroupIdRegex = /\bdata-group-id\s*=\s*(["']?)(\d+)\1/gi;
const htmlTokenRegex = /(<[^>]+>)/s;
const htmlStartTagRegex = /^<\s*([a-zA-Z][\w:-]*)\b/s;
const htmlEndTagRegex = /^<\s*\/\s*([a-zA-Z][\w:-]*)\s*>/s;
const imgTagRegex = /<img\b[^>]*>/gis;
const anyHtmlTagRegex = /<[^>]+>/gs;
const clozeRegex = /\{\{c\d+::(.*?)(::.*?)?\}\}/gs;
const htmlVoidTags = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'param',
    'source',
    'track',
    'wbr',
]);

const namedHtmlEntities: { [name: string]: string } = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: '\u00a0',
};

export const decodeHtmlEntities = (value: string) =>
    value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity: string) => {
        if (entity[0] === '#') {
            const codePoint =
                entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
            return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
                ? String.fromCodePoint(codePoint)
                : match;
        }

        return namedHtmlEntities[entity.toLowerCase()] ?? match;
    });

export const htmlToPlainText = (value: string) =>
    decodeHtmlEntities(
        value
            .replace(clozeRegex, '$1')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(anyHtmlTagRegex, '')
    );

// Normalizes a word so that two notes can be compared for being exact duplicates: strips markup,
// removes all whitespace and folds case.
export const normalizeFieldGroupingWord = (value: string) =>
    htmlToPlainText(value ?? '')
        .replace(/\s+/g, '')
        .toLowerCase();

export const extractGroupIds = (value: string): Set<number> => {
    const ids = new Set<number>();

    for (const match of (value ?? '').matchAll(dataGroupIdRegex)) {
        ids.add(Number(match[2]));
    }

    return ids;
};

export const replaceGroupIds = (value: string, replacements: Map<number, number>) =>
    (value ?? '').replace(dataGroupIdRegex, (match, quote: string, id: string) => {
        const newId = replacements.get(Number(id));

        if (newId === undefined) {
            return match;
        }

        return `data-group-id=${quote}${newId}${quote}`;
    });

const htmlFragmentHasContent = (value: string) =>
    decodeHtmlEntities(value.replace(anyHtmlTagRegex, ''))
        .replace(/\u00a0/g, '')
        .trim().length > 0;

const isSelfClosingTag = (token: string, tagName: string) =>
    htmlVoidTags.has(tagName.toLowerCase()) || token.trimEnd().endsWith('/>');

// Wraps ungrouped runs of a text-like field in a grouped span. Fragments that already carry a
// data-group-id are preserved as-is so that groups are never nested.
export const groupTextFragment = (value: string, groupId: number): string => {
    if (!value) {
        return '';
    }

    const output: string[] = [];
    let ungrouped: string[] = [];
    let grouped: string[] | undefined;
    let groupedDepth = 0;

    const flushUngrouped = () => {
        if (ungrouped.length === 0) {
            return;
        }

        const fragment = ungrouped.join('');
        ungrouped = [];

        if (htmlFragmentHasContent(fragment)) {
            output.push(`<span data-group-id="${groupId}">${fragment}</span>`);
        } else {
            output.push(fragment);
        }
    };

    for (const token of value.split(htmlTokenRegex)) {
        if (token === '') {
            continue;
        }

        if (grouped !== undefined) {
            grouped.push(token);
            const startMatch = htmlStartTagRegex.exec(token);
            const endMatch = htmlEndTagRegex.exec(token);

            if (endMatch) {
                --groupedDepth;
            } else if (startMatch && !isSelfClosingTag(token, startMatch[1])) {
                ++groupedDepth;
            }

            if (groupedDepth <= 0) {
                output.push(grouped.join(''));
                grouped = undefined;
                groupedDepth = 0;
            }

            continue;
        }

        const startMatch = htmlStartTagRegex.exec(token);

        if (startMatch && new RegExp(dataGroupIdRegex.source, 'i').test(token)) {
            flushUngrouped();

            if (isSelfClosingTag(token, startMatch[1])) {
                output.push(token);
            } else {
                grouped = [token];
                groupedDepth = 1;
            }

            continue;
        }

        ungrouped.push(token);
    }

    if (grouped !== undefined) {
        output.push(grouped.join(''));
    }

    flushUngrouped();
    return output.join('');
};

// Adds data-group-id directly to every ungrouped <img> element, as Kiku expects for picture fields.
export const groupImageFragment = (value: string, groupId: number): string =>
    (value ?? '').replace(imgTagRegex, (tag) => {
        if (new RegExp(dataGroupIdRegex.source, 'i').test(tag)) {
            return tag;
        }

        return `${tag.slice(0, 4)} data-group-id="${groupId}"${tag.slice(4)}`;
    });

export interface GroupIdAllocation {
    readonly targetGroupId: number;
    readonly sourceGroupId: number;
    readonly replacements: Map<number, number>;
}

// Chooses group IDs so that the new (source) context sorts on the requested side of the existing
// (target) groups. Existing group IDs are only rewritten when a "back" placement runs out of
// positive IDs.
export const allocateGroupIds = (
    existingGroupIds: Set<number>,
    targetNoteId: number,
    order: FieldGroupingOrder,
    preferredSourceGroupId: number
): GroupIdAllocation => {
    let targetGroupId = targetNoteId;
    const replacements = new Map<number, number>();

    if (order === 'back') {
        const smallestGroupId = Math.min(targetGroupId, ...existingGroupIds);

        if (smallestGroupId <= 1) {
            for (const groupId of existingGroupIds) {
                replacements.set(groupId, groupId + 1);
            }

            if (targetGroupId <= 1) {
                targetGroupId = 2;
            }

            return { targetGroupId, sourceGroupId: 1, replacements };
        }

        return { targetGroupId, sourceGroupId: smallestGroupId - 1, replacements };
    }

    const largestGroupId = Math.max(targetGroupId, ...existingGroupIds);
    const sourceGroupId = preferredSourceGroupId > largestGroupId ? preferredSourceGroupId : largestGroupId + 1;
    return { targetGroupId, sourceGroupId, replacements };
};

export interface BuildGroupedFieldsParams {
    // Field values of the new context being merged in
    readonly sourceFields: { [fieldName: string]: string };
    // Current field values of the existing note that the context is merged into
    readonly targetFields: { [fieldName: string]: string };
    // How each field should be grouped; fields not listed here are not touched
    readonly fieldModes: { [fieldName: string]: FieldGroupingMode };
    readonly targetNoteId: number;
    readonly order: FieldGroupingOrder;
    // Used as the new context's group ID if it sorts on the requested side (e.g. a timestamp, which Kiku renders as a date)
    readonly preferredSourceGroupId: number;
}

export const buildGroupedFields = ({
    sourceFields,
    targetFields,
    fieldModes,
    targetNoteId,
    order,
    preferredSourceGroupId,
}: BuildGroupedFieldsParams): { [fieldName: string]: string } => {
    const fieldNames = Object.keys(fieldModes);
    const existingGroupIds = new Set<number>();

    for (const fieldName of fieldNames) {
        for (const id of extractGroupIds(sourceFields[fieldName] ?? '')) {
            existingGroupIds.add(id);
        }

        for (const id of extractGroupIds(targetFields[fieldName] ?? '')) {
            existingGroupIds.add(id);
        }
    }

    const { targetGroupId, sourceGroupId, replacements } = allocateGroupIds(
        existingGroupIds,
        targetNoteId,
        order,
        preferredSourceGroupId
    );
    const merged: { [fieldName: string]: string } = {};

    for (const fieldName of fieldNames) {
        let sourceValue = sourceFields[fieldName] ?? '';
        let targetValue = targetFields[fieldName] ?? '';

        if (sourceValue.trim() === '' && targetValue.trim() === '') {
            continue;
        }

        if (replacements.size > 0) {
            sourceValue = replaceGroupIds(sourceValue, replacements);
            targetValue = replaceGroupIds(targetValue, replacements);
        }

        const group = fieldModes[fieldName] === 'image' ? groupImageFragment : groupTextFragment;
        const groupedSource = group(sourceValue, sourceGroupId);
        const groupedTarget = group(targetValue, targetGroupId);
        const ordered = order === 'back' ? [groupedTarget, groupedSource] : [groupedSource, groupedTarget];
        merged[fieldName] = ordered.filter((value) => value !== '').join('\n');
    }

    return merged;
};
