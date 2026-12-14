import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { $, $$, expectExists, mount, tick } from '../support/dom.ts';
import '@/assets/tools/nether-portal-linker.ts';
import '@/assets/tools/portal-placement-map.ts';

const STORAGE_KEY = 'rumkin.nether-portals';

/** The portal rows, in the order the page shows them. */
const rows = () => $$('nether-portal-linker .portal-row');

/** A row picked out by its name and dimension, e.g. "Storage" in the Nether. */
const row = (name: string, dimension: 'Overworld' | 'Nether') => {
    const groups = $$('nether-portal-linker h2').filter((h) =>
        h.textContent?.trim().startsWith(`${dimension} portals`),
    );
    const group = groups[0]?.parentElement;
    const found = group
        ? $$('.portal-row', group).find(
              (r) => $<HTMLInputElement>('input.name', r)?.value === name,
          )
        : undefined;

    if (!found) {
        throw new Error(`No ${dimension} portal named ${name}`);
    }

    return found;
};

const coordinates = (r: HTMLElement) =>
    $$<HTMLInputElement>('input.coordinate', r).map((i) => i.value);

/** The overview's rows as cell text: portal, leads to, way back, status. */
const overview = () =>
    $$('tbody tr', $$('nether-portal-linker .scroll')[0]).map((tr) =>
        [...tr.children].map((td) => td.textContent?.trim() ?? ''),
    );

/** The overview's status for each portal, keyed by its label. */
const statuses = () =>
    Object.fromEntries(overview().map((cells) => [cells[0], cells[3]]));

describe('<nether-portal-linker> moving and leaving out', () => {
    beforeAll(async () => {
        await customElements.whenDefined('nether-portal-linker');
    });

    beforeEach(async () => {
        localStorage.removeItem(STORAGE_KEY);
        await mount('<nether-portal-linker></nether-portal-linker>');
        $$('nether-portal-linker button')
            .find((b) => b.textContent?.trim() === 'Load the example')!
            .click();
        await expectExists('nether-portal-linker .scroll');
    });

    it('keeps the controls closed until asked for', () => {
        expect(rows()).toHaveLength(9);
        expect(
            $$<HTMLDetailsElement>('nether-portal-linker details.adjust').some(
                (d) => d.open,
            ),
        ).toBe(false);
        // Every portal counts until it is left out.
        expect(
            $$<HTMLInputElement>('nether-portal-linker .include input').every(
                (i) => i.checked,
            ),
        ).toBe(true);
    });

    it('moves both ends one block, and the links follow', async () => {
        const farm = row('Farm', 'Overworld');

        expect(coordinates(farm)).toEqual([
            '287',
            '64',
            '-150',
            '288',
            '64',
            '-150',
        ]);
        expect(statuses()['Farm (Overworld)']).toBe('Depends where you stand');

        $('.compass .west', farm)!.click();
        await tick();
        expect(coordinates(row('Farm', 'Overworld'))).toEqual([
            '286',
            '64',
            '-150',
            '287',
            '64',
            '-150',
        ]);

        $('.compass .north', row('Farm', 'Overworld'))!.click();
        $(
            '.height button[aria-label^="Move up"]',
            row('Farm', 'Overworld'),
        )!.click();
        await tick();
        expect(coordinates(row('Farm', 'Overworld'))).toEqual([
            '286',
            '65',
            '-151',
            '287',
            '65',
            '-151',
        ]);

        // A block west puts all of Farm's standing area on one side of the
        // line at X 288, so it no longer splits.
        expect(statuses()['Farm (Overworld)']).not.toBe(
            'Depends where you stand',
        );
    });

    it('leaves a portal out of every search, and brings it back', async () => {
        expect(statuses()['Storage (Nether)']).toBe('Depends where you stand');
        expect(statuses()['Storage (Overworld)']).toBe('One way only');

        const include = $<HTMLInputElement>(
            '.include input',
            row('Storage', 'Nether'),
        )!;
        include.checked = false;
        include.dispatchEvent(new Event('change', { bubbles: true }));
        await tick();

        const storage = row('Storage', 'Nether');
        expect(storage.classList.contains('ignored')).toBe(true);
        expect($('.left-out', storage)?.textContent?.trim()).toBe('Left out');
        expect(statuses()['Storage (Nether)']).toBe('Left out');
        expect(
            JSON.parse(localStorage.getItem(STORAGE_KEY)!).rows.filter(
                (r: { ignored?: boolean }) => r.ignored,
            ),
        ).toHaveLength(1);

        // With the Nether Storage gone, the Overworld one falls to Farm.
        const line = overview().find(
            (cells) => cells[0] === 'Storage (Overworld)',
        );
        expect(line?.[1]).toBe('Farm');

        $$('button', storage)
            .find((b) => b.textContent?.trim() === 'Details')!
            .click();
        await tick();
        expect(
            $$('nether-portal-linker p').some((p) =>
                p.textContent?.includes('Storage (Nether) is left out'),
            ),
        ).toBe(true);

        include.checked = true;
        include.dispatchEvent(new Event('change', { bubbles: true }));
        await tick();
        expect(statuses()['Storage (Nether)']).toBe('Depends where you stand');
    });

    it('treats a portal saved before this existed as included', async () => {
        localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
                rows: [
                    {
                        id: 'p1',
                        name: 'Old',
                        dimension: 'overworld',
                        fx: '0',
                        fy: '64',
                        fz: '0',
                        lx: '1',
                        ly: '64',
                        lz: '0',
                        height: '3',
                    },
                ],
                selectedId: '',
            }),
        );
        await mount('<nether-portal-linker></nether-portal-linker>');
        await expectExists('nether-portal-linker .scroll');

        expect(statuses()['Old (Overworld)']).toBe('Nothing in reach');
        expect(
            $<HTMLInputElement>('nether-portal-linker .include input')!.checked,
        ).toBe(true);
    });

    it('cannot move a portal that is not filled in, or past the build height', async () => {
        const farm = row('Farm', 'Overworld');
        const y = $$<HTMLInputElement>('input.coordinate', farm);

        for (const input of [y[1], y[4]]) {
            input.value = '315';
            input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        await tick();

        const up = () =>
            $<HTMLButtonElement>(
                '.height button[aria-label^="Move up"]',
                row('Farm', 'Overworld'),
            )!;
        expect(up().disabled).toBe(true);
        expect(
            $<HTMLButtonElement>('.compass .north', row('Farm', 'Overworld'))!
                .disabled,
        ).toBe(false);

        const x = $$<HTMLInputElement>(
            'input.coordinate',
            row('Farm', 'Overworld'),
        )[0];
        x.value = '';
        x.dispatchEvent(new Event('input', { bubbles: true }));
        await tick();
        expect(
            $$<HTMLButtonElement>(
                '.compass button, .height button',
                row('Farm', 'Overworld'),
            ).every((b) => b.disabled),
        ).toBe(true);
    });

    it('copies a portal below itself, left out and ready to move', async () => {
        const before = statuses();

        $$('.copy button', row('Farm', 'Nether'))[0].click();
        await expectExists('nether-portal-linker .portal-row.ignored');

        const names = $$<HTMLInputElement>(
            'input.name',
            row('Farm', 'Nether').parentElement!,
        ).map((input) => input.value);
        expect(names).toEqual([
            'Home',
            'Storage',
            'Farm',
            'Farm (copy)',
            'Mine',
            'Fortress',
        ]);

        const copy = row('Farm (copy)', 'Nether');
        expect(coordinates(copy)).toEqual(coordinates(row('Farm', 'Nether')));
        expect(copy.classList.contains('ignored')).toBe(true);

        // Left out, the copy changes nothing until it is moved and ticked.
        const { 'Farm (copy) (Nether)': added, ...rest } = statuses();
        expect(added).toBe('Left out');
        expect(rest).toEqual(before);

        await expect
            .poll(() => $<HTMLDetailsElement>('details.adjust', copy)!.open)
            .toBe(true);

        $$('.copy button', row('Farm', 'Nether'))[0].click();
        await tick();
        expect(
            rows().some(
                (r) =>
                    $<HTMLInputElement>('input.name', r)?.value ===
                    'Farm (copy 2)',
            ),
        ).toBe(true);
    });
});
