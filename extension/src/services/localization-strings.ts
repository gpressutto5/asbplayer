// Overlays downloaded localization strings on top of the strings bundled with the extension.
// Downloaded strings win, but any key they lack (e.g. because the extension shipped new strings
// before the remote localization was updated) falls back to the bundled value instead of
// rendering as a raw i18n key.
export const mergeLocalizationStrings = (downloaded: any, bundled: any): any => {
    if (!isPlainObject(downloaded)) {
        return bundled;
    }

    if (!isPlainObject(bundled)) {
        return downloaded;
    }

    const merged: { [key: string]: any } = { ...bundled };

    for (const [key, value] of Object.entries(downloaded)) {
        merged[key] =
            isPlainObject(value) && isPlainObject(bundled[key]) ? mergeLocalizationStrings(value, bundled[key]) : value;
    }

    return merged;
};

const isPlainObject = (value: any): value is { [key: string]: any } =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
