import { describe, expect, it } from 'vitest';
import { mergeLocalizationStrings } from '@project/extension/src/services/localization-strings';

describe('mergeLocalizationStrings', () => {
    it('prefers downloaded strings but fills in keys missing from them', () => {
        const bundled = { settings: { a: 'bundled a', b: 'bundled b', nested: { c: 'bundled c' } }, extra: { d: 'd' } };
        const downloaded = { settings: { a: 'downloaded a', nested: {} } };

        expect(mergeLocalizationStrings(downloaded, bundled)).toEqual({
            settings: { a: 'downloaded a', b: 'bundled b', nested: { c: 'bundled c' } },
            extra: { d: 'd' },
        });
    });

    it('does not mutate its inputs', () => {
        const bundled = { settings: { a: 'a' } };
        const downloaded = { settings: { b: 'b' } };
        mergeLocalizationStrings(downloaded, bundled);
        expect(bundled).toEqual({ settings: { a: 'a' } });
        expect(downloaded).toEqual({ settings: { b: 'b' } });
    });

    it('falls back to the other side when one is not an object', () => {
        expect(mergeLocalizationStrings(undefined, { a: 'a' })).toEqual({ a: 'a' });
        expect(mergeLocalizationStrings({ a: 'a' }, undefined)).toEqual({ a: 'a' });
    });
});
