// The tags rendered in board staff posts. Anything else, [spoiler] and [code] included, stays as text.
export const ALLOWED_BBCODE_TAGS = ['b', 'i', 'u', 's', 'color', 'size', 'quote', 'url'];

// An opening or closing rendered tag, with or without a value: [b], [/b], [color=red].
const BBCODE_TAG_REGEX = new RegExp(String.raw`\[\/?(?:${ALLOWED_BBCODE_TAGS.join('|')})(?:=[^\]\r\n]*)?\]`, 'gi');

/**
 * Drops the tags a staff post renders, for plain-text previews. The rest of the text stays as written: @bbob/parser
 * would rewrite other bracketed text, such as `[dice=1d6]` into `[dice]`.
 */
export const stripBbcode = (content: string): string => content.replace(BBCODE_TAG_REGEX, '');
