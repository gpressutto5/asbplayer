import { describe, expect, it } from 'vitest';
import {
    allocateGroupIds,
    buildGroupedFields,
    extractGroupIds,
    groupImageFragment,
    groupTextFragment,
    htmlToPlainText,
    normalizeFieldGroupingWord,
    replaceGroupIds,
} from '@project/common/integrations/anki/field-grouping';

describe('normalizeFieldGroupingWord', () => {
    it('strips markup, entities, whitespace and case', () => {
        expect(normalizeFieldGroupingWord(' <b>Tabe</b>&nbsp;RU ')).toEqual('taberu');
        expect(normalizeFieldGroupingWord('食べる')).toEqual('食べる');
        expect(normalizeFieldGroupingWord('{{c1::食べる::verb}}')).toEqual('食べる');
    });

    it('treats different words as different', () => {
        expect(normalizeFieldGroupingWord('食べる')).not.toEqual(normalizeFieldGroupingWord('食べた'));
    });
});

describe('htmlToPlainText', () => {
    it('converts line breaks and decodes entities', () => {
        expect(htmlToPlainText('a<br>b &amp; c &#x3042; &#12354;')).toEqual('a\nb & c あ あ');
    });
});

describe('extractGroupIds / replaceGroupIds', () => {
    it('extracts ids with any quoting style', () => {
        expect(
            [
                ...extractGroupIds(
                    `<span data-group-id="10">a</span><img data-group-id='20' src="x"><span data-group-id=30>b</span>`
                ),
            ].sort()
        ).toEqual([10, 20, 30]);
    });

    it('replaces only mapped ids and keeps quoting', () => {
        const replaced = replaceGroupIds(
            `<span data-group-id="1">a</span><img data-group-id='2' src="x"><span data-group-id="3">b</span>`,
            new Map([
                [1, 2],
                [2, 3],
            ])
        );
        expect(replaced).toEqual(
            `<span data-group-id="2">a</span><img data-group-id='3' src="x"><span data-group-id="3">b</span>`
        );
    });
});

describe('groupTextFragment', () => {
    it('wraps plain text', () => {
        expect(groupTextFragment('この文は新しい文脈です。', 5)).toEqual(
            '<span data-group-id="5">この文は新しい文脈です。</span>'
        );
    });

    it('wraps text containing markup and sound tags', () => {
        expect(groupTextFragment('<b>強調</b>された文<br>[sound:a.mp3]', 5)).toEqual(
            '<span data-group-id="5"><b>強調</b>された文<br>[sound:a.mp3]</span>'
        );
    });

    it('returns empty for empty input', () => {
        expect(groupTextFragment('', 5)).toEqual('');
    });

    it('does not wrap whitespace-only fragments', () => {
        expect(groupTextFragment('  \n ', 5)).toEqual('  \n ');
        expect(groupTextFragment('<br>&nbsp;', 5)).toEqual('<br>&nbsp;');
    });

    it('preserves existing groups and wraps only the ungrouped runs', () => {
        expect(groupTextFragment('old prefix<span data-group-id="20">already grouped</span>old suffix', 10)).toEqual(
            '<span data-group-id="10">old prefix</span><span data-group-id="20">already grouped</span><span data-group-id="10">old suffix</span>'
        );
    });

    it('does not nest groups inside of nested markup', () => {
        const value = '<div data-group-id="20"><b>x</b><br><span>y</span></div>\n<span data-group-id="21">z</span>';
        expect(groupTextFragment(value, 10)).toEqual(value);
    });

    it('leaves a fragment consisting only of groups untouched', () => {
        const value = '<span data-group-id="20">a</span>\n<span data-group-id="21">b</span>';
        expect(groupTextFragment(value, 10)).toEqual(value);
    });

    it('handles self-closing grouped tags', () => {
        expect(groupTextFragment('<img data-group-id="20" src="x"/>text', 10)).toEqual(
            '<img data-group-id="20" src="x"/><span data-group-id="10">text</span>'
        );
    });

    it('handles single-quoted group attributes', () => {
        expect(groupTextFragment("<span data-group-id='20'>a</span>b", 10)).toEqual(
            `<span data-group-id='20'>a</span><span data-group-id="10">b</span>`
        );
    });
});

describe('groupImageFragment', () => {
    it('adds the attribute to ungrouped images only', () => {
        expect(groupImageFragment('<img src="a.jpeg"><img data-group-id="3" src="b.jpeg">', 7)).toEqual(
            '<img data-group-id="7" src="a.jpeg"><img data-group-id="3" src="b.jpeg">'
        );
    });

    it('handles uppercase tags', () => {
        expect(groupImageFragment('<IMG src="a.jpeg">', 7)).toEqual('<IMG data-group-id="7" src="a.jpeg">');
    });

    it('does not wrap non-image content', () => {
        expect(groupImageFragment('text', 7)).toEqual('text');
    });
});

describe('allocateGroupIds', () => {
    it('uses the preferred id at the front when it is the largest', () => {
        expect(allocateGroupIds(new Set([5, 6]), 100, 'front', 200)).toEqual({
            targetGroupId: 100,
            sourceGroupId: 200,
            replacements: new Map(),
        });
    });

    it('falls back to largest + 1 at the front', () => {
        expect(allocateGroupIds(new Set([5, 300]), 100, 'front', 200)).toEqual({
            targetGroupId: 100,
            sourceGroupId: 301,
            replacements: new Map(),
        });
    });

    it('uses smallest - 1 at the back', () => {
        expect(allocateGroupIds(new Set([5, 300]), 100, 'back', 200)).toEqual({
            targetGroupId: 100,
            sourceGroupId: 4,
            replacements: new Map(),
        });
    });

    it('shifts existing ids up when there is no room at the back', () => {
        expect(allocateGroupIds(new Set([1, 2]), 1, 'back', 200)).toEqual({
            targetGroupId: 2,
            sourceGroupId: 1,
            replacements: new Map([
                [1, 2],
                [2, 3],
            ]),
        });
    });
});

describe('buildGroupedFields', () => {
    const fieldModes = { Sentence: 'text', Picture: 'image', Audio: 'text', Misc: 'text' } as const;

    it('merges a new context in front of an ungrouped target', () => {
        const merged = buildGroupedFields({
            sourceFields: { Sentence: '新しい文', Picture: '<img src="new.jpeg">', Audio: '[sound:new.mp3]' },
            targetFields: { Sentence: '古い文', Picture: '<img src="old.jpeg">', Audio: '[sound:old.mp3]', Misc: '' },
            fieldModes,
            targetNoteId: 1000,
            order: 'front',
            preferredSourceGroupId: 2000,
        });

        expect(merged).toEqual({
            Sentence: '<span data-group-id="2000">新しい文</span>\n<span data-group-id="1000">古い文</span>',
            Picture: '<img data-group-id="2000" src="new.jpeg">\n<img data-group-id="1000" src="old.jpeg">',
            Audio: '<span data-group-id="2000">[sound:new.mp3]</span>\n<span data-group-id="1000">[sound:old.mp3]</span>',
        });
    });

    it('merges a new context behind the target', () => {
        const merged = buildGroupedFields({
            sourceFields: { Sentence: '新しい文' },
            targetFields: { Sentence: '古い文' },
            fieldModes: { Sentence: 'text' },
            targetNoteId: 1000,
            order: 'back',
            preferredSourceGroupId: 2000,
        });

        expect(merged).toEqual({
            Sentence: '<span data-group-id="1000">古い文</span>\n<span data-group-id="999">新しい文</span>',
        });
    });

    it('preserves existing groups on the target and allocates above them', () => {
        const merged = buildGroupedFields({
            sourceFields: { Sentence: '三番目' },
            targetFields: {
                Sentence: '<span data-group-id="5000">二番目</span>\n<span data-group-id="1000">一番目</span>',
            },
            fieldModes: { Sentence: 'text' },
            targetNoteId: 1000,
            order: 'front',
            preferredSourceGroupId: 2000,
        });

        expect(merged).toEqual({
            Sentence:
                '<span data-group-id="5001">三番目</span>\n<span data-group-id="5000">二番目</span>\n<span data-group-id="1000">一番目</span>',
        });
    });

    it('groups target-only fields so that contexts stay aligned', () => {
        const merged = buildGroupedFields({
            sourceFields: { Sentence: '新しい文' },
            targetFields: { Sentence: '古い文', Misc: 'note' },
            fieldModes: { Sentence: 'text', Misc: 'text' },
            targetNoteId: 1000,
            order: 'front',
            preferredSourceGroupId: 2000,
        });

        expect(merged).toEqual({
            Sentence: '<span data-group-id="2000">新しい文</span>\n<span data-group-id="1000">古い文</span>',
            Misc: '<span data-group-id="1000">note</span>',
        });
    });

    it('skips fields that are empty on both sides', () => {
        const merged = buildGroupedFields({
            sourceFields: { Sentence: 'a' },
            targetFields: { Sentence: 'b', Misc: '  ' },
            fieldModes: { Sentence: 'text', Misc: 'text' },
            targetNoteId: 1000,
            order: 'front',
            preferredSourceGroupId: 2000,
        });

        expect(Object.keys(merged)).toEqual(['Sentence']);
    });

    it('shifts all existing ids consistently across fields when placing at the back with no room', () => {
        const merged = buildGroupedFields({
            sourceFields: { Sentence: 'new', Picture: '<img src="new.jpeg">' },
            targetFields: {
                Sentence: '<span data-group-id="1">old</span>',
                Picture: '<img data-group-id="1" src="old.jpeg">',
            },
            fieldModes: { Sentence: 'text', Picture: 'image' },
            targetNoteId: 1,
            order: 'back',
            preferredSourceGroupId: 2000,
        });

        expect(merged).toEqual({
            Sentence: '<span data-group-id="2">old</span>\n<span data-group-id="1">new</span>',
            Picture: '<img data-group-id="2" src="old.jpeg">\n<img data-group-id="1" src="new.jpeg">',
        });
    });
});
