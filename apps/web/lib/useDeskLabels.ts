'use client';

import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import type { DeskLabels, HelpEntry } from '@hakemli/forms';

const ENTRIES: HelpEntry[] = [
  'answer', 'toggle', 'slide', 'rank', 'ends', 'items', 'nextItem', 'nextTask', 'prevTask', 'nextOpen', 'togglePlay', 'restart', 'mute', 'zoom', 'undo', 'help', 'escape',
  'inputs', 'inputPrev', 'inputNext', 'board', 'switch', 'frameBack', 'frameForward', 'slower', 'faster', 'enter', 'submit',
];

/** The desk's words from the `desk` catalog: the forms package has none of its own. */
export function useDeskLabels(): DeskLabels {
  const t = useTranslations('desk');
  const m = useTranslations('desk.media');
  return useMemo(
    () => ({
      media: {
        a: m('a'),
        b: m('b'),
        reference: m('reference'),
        inputs: m('inputs'),
        loading: m('loading'),
        textFailed: m('textFailed'),
        mediaFailed: m('mediaFailed'),
        noWaveform: m('noWaveform'),
        open: m('open'),
        play: m('play'),
        pause: m('pause'),
        close: m('close'),
        previous: m('previous'),
        next: m('next'),
        audible: m('audible'),
        onlyHere: m('onlyHere'),
        position: (index: number, total: number) => m('position', { index, total }),
      },
      progress: (index: number, total: number) => t('progress', { index, total }),
      preview: t('preview'),
      help: t('help'),
      submit: t('submit'),
      undo: t('undo'),
      locked: t('locked'),
      optional: t('optional'),
      missing: t('missing'),
      tagPlaceholder: t('tagPlaceholder'),
      textPlaceholder: t('textPlaceholder'),
      removeTag: (tag: string) => t('removeTag', { tag }),
      place: (place: number) => t('place', { place }),
      nextNamed: (what: string) => t('nextNamed', { what }),
      startOver: t('startOver'),
      item: (place: number) => t('item', { place }),
      itemScore: (place: number) => t('itemScore', { place }),
      done: t('done'),
      doneBody: t('doneBody'),
      keys: Object.fromEntries(ENTRIES.map((entry) => [entry, t(`keys.${entry}`)])) as Record<HelpEntry, string>,
    }),
    [t, m],
  );
}
