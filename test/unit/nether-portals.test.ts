import { describe, expect, it } from 'vitest';
import {
    PlacementTester,
    formatFeet,
    formatStep,
    idealPartner,
    linkReport,
    moveEnds,
    placementAt,
    placementGrid,
    readPortal,
    routeDiagram,
    listValues,
    coordinatesIn,
    copyName,
    search,
    standingArea,
    steps,
    summarize,
    teleportScale,
    type Dimension,
    type Portal,
    type PortalSpec,
} from '@/assets/tools/nether-portals.ts';

let nextId = 0;

/** A portal from the obsidian under each end, as the page takes them. */
function portal(
    dimension: Dimension,
    first: [number, number, number],
    last: [number, number, number],
    height = 3,
    name = `p${(nextId += 1)}`,
): Portal {
    const read = readPortal({
        id: name,
        name,
        dimension,
        first: { x: first[0], y: first[1], z: first[2] },
        last: { x: last[0], y: last[1], z: last[2] },
        height,
    });

    if (!read.portal) {
        throw new Error(read.problems.join(' '));
    }

    return read.portal;
}

describe('readPortal', () => {
    it('works out the axis and the portal blocks from the obsidian', () => {
        const p = portal('overworld', [801, 64, 1600], [800, 64, 1600]);

        expect(p.axis).toBe('x');
        expect(p.width).toBe(2);
        expect(p.min).toEqual({ x: 800, y: 65, z: 1600 });
        expect(p.max).toEqual({ x: 801, y: 67, z: 1600 });
    });

    it('handles a portal running north to south', () => {
        const p = portal('nether', [5, 70, -3], [5, 70, 0], 4);

        expect(p.axis).toBe('z');
        expect(p.width).toBe(4);
        expect(p.min).toEqual({ x: 5, y: 71, z: -3 });
        expect(p.max).toEqual({ x: 5, y: 74, z: 0 });
    });

    it('explains each kind of mistake', () => {
        const read = (
            first: [number, number, number],
            last: [number, number, number],
            height = 3,
        ) =>
            readPortal({
                id: 'a',
                name: 'a',
                dimension: 'overworld',
                first: { x: first[0], y: first[1], z: first[2] },
                last: { x: last[0], y: last[1], z: last[2] },
                height,
            }).problems.join(' ');

        expect(read([0, 64, 0], [NaN, 64, 0])).toMatch(/Fill in/);
        expect(read([0, 64, 0], [0, 64, 0])).toMatch(/same block/);
        expect(read([0, 64, 0], [1, 64, 1])).toMatch(/straight line/);
        expect(read([0, 64, 0], [1, 65, 0])).toMatch(/same Y/);
        expect(read([0, 64, 0], [21, 64, 0])).toMatch(/22 blocks wide/);
        expect(read([0, 64, 0], [1, 64, 0], 2)).toMatch(/3 to 21/);
        expect(read([0.5, 64, 0], [1, 64, 0])).toMatch(/whole numbers/);
        expect(read([0, 64, 0], [20, 64, 0], 21)).toBe('');
    });
});

describe('teleportScale', () => {
    it('is an eighth going in and eight coming out', () => {
        expect(teleportScale('overworld', 'nether')).toBe(0.125);
        expect(teleportScale('nether', 'overworld')).toBe(8);
    });
});

describe('standingArea', () => {
    it('keeps the feet off the frame along the opening, and lets them hang out across it', () => {
        const area = standingArea(
            portal('overworld', [800, 64, 1600], [801, 64, 1600]),
        );

        expect(area.x).toEqual({ from: 800.3, to: 801.7 });
        expect(area.z.from).toBeCloseTo(1599.70001, 8);
        expect(area.z.to).toBeCloseTo(1601.29999, 8);
        expect(area.y).toBe(65);
    });
});

describe('steps', () => {
    it('rounds down, so a negative coordinate goes further from zero', () => {
        // -100 / 8 is -12.5, and the game makes that -13, not -12.
        const z = steps({ from: -100.3, to: -98.7 }, 1 / 8);

        expect(z.map((s) => s.value)).toEqual([-13]);

        const x = steps({ from: -0.7, to: 0.7 }, 1 / 8);

        expect(x.map((s) => s.value)).toEqual([-1, 0]);
        expect(x[0]).toEqual({
            value: -1,
            from: -0.7,
            to: 0,
            toIncluded: false,
        });
        expect(x[1]).toEqual({ value: 0, from: 0, to: 0.7, toIncluded: true });
    });

    it('gives a two-wide Nether portal twelve by fourteen Overworld spots', () => {
        const report = linkReport(
            portal('nether', [99, 64, 200], [100, 64, 200]),
            [],
        );

        expect(report.xSteps.map((s) => s.value)).toEqual([
            794, 795, 796, 797, 798, 799, 800, 801, 802, 803, 804, 805,
        ]);
        expect(report.zSteps[0].value).toBe(1597);
        expect(report.zSteps.at(-1)?.value).toBe(1610);
        expect(report.routes).toHaveLength(12 * 14);
    });
});

describe('search', () => {
    it('reaches exactly 16 blocks in the Nether, in a square, at any height', () => {
        const target = { x: 0, y: 65, z: 0 };
        const near = portal('nether', [15, 200, 15], [16, 200, 15]);
        const far = portal('nether', [17, 64, 0], [18, 64, 0]);

        expect(search(target, [far], 16).entry).toBeNull();
        expect(search(target, [near, far], 16).entry?.portal).toBe(near);
    });

    it('measures straight through, height included', () => {
        // Three blocks away but 22 blocks down loses to ten blocks away level.
        const target = { x: 0, y: 65, z: 0 };
        const low = portal('nether', [3, 40, 0], [4, 40, 0]);
        const level = portal('nether', [10, 64, 0], [11, 64, 0]);

        expect(search(target, [low, level], 16).entry?.portal).toBe(level);
    });

    it('counts every portal block, not just the bottom row', () => {
        // The top of a tall portal is what is close.
        const target = { x: 0, y: 90, z: 0 };
        const tall = portal('nether', [0, 64, 5], [1, 64, 5], 21);
        const short = portal('nether', [0, 85, 8], [1, 85, 8]);
        const best = search(target, [short, tall], 16);

        expect(best.entry?.portal).toBe(tall);
        expect(best.entry?.block).toEqual({ x: 0, y: 85, z: 5 });
    });

    it('breaks a tie with the lower block, and reports a dead heat', () => {
        const target = { x: 0, y: 65, z: 0 };
        const above = portal('nether', [5, 64, -10], [5, 64, -9]);
        const below = portal('nether', [5, 61, 10], [5, 61, 9]);

        // Above: nearest block (5, 65, -9), 25 + 81 = 106.
        // Below: nearest block (5, 64, 9), 25 + 1 + 81 = 107, so above wins
        // outright; lift it by one and they tie on distance, low wins.
        expect(search(target, [above, below], 16).entry?.portal).toBe(above);

        const twin = portal('nether', [5, 64, 10], [5, 64, 9]);
        const tie = search(target, [above, twin], 16);

        expect(tie.entry?.portal).toBe(above);
        expect(tie.tied.map((t) => t.portal)).toEqual([twin]);

        const lower = portal('nether', [-5, 63, -10], [-5, 63, -9]);
        const lowerWins = search(target, [above, lower], 16);

        // (-5, 64, -9) is 25 + 1 + 81 = 107 away, so it is farther and loses.
        expect(lowerWins.entry?.portal).toBe(above);
    });

    it('prefers the lower block when the distance is the same', () => {
        const target = { x: 0, y: 65, z: 0 };
        // Nearest blocks (0, 66, 3) and (0, 64, 3): both 1 + 9 = 10 away.
        const higher = portal('nether', [-1, 65, 3], [0, 65, 3]);
        const lower = portal('nether', [-1, 60, -3], [0, 60, -3], 4);

        expect(search(target, [higher, lower], 16).entry?.portal).toBe(lower);
        expect(search(target, [lower, higher], 16).entry?.portal).toBe(lower);
    });
});

describe('linkReport', () => {
    it('shows one portal leading two places when it straddles an eighth', () => {
        const source = portal('overworld', [807, 64, 0], [808, 64, 0]);
        const west = portal('nether', [98, 64, 0], [99, 64, 0], 3, 'west');
        const east = portal('nether', [102, 64, 0], [103, 64, 0], 3, 'east');
        const report = linkReport(source, [source, west, east]);

        expect(report.xSteps.map((s) => s.value)).toEqual([100, 101]);
        expect(formatStep('X', report.xSteps[0])).toBe('807.300 ≤ X < 808.000');
        expect(formatStep('X', report.xSteps[1])).toBe('808.000 ≤ X ≤ 808.700');
        expect(report.winners.map((p) => p.name).sort()).toEqual([
            'east',
            'west',
        ]);
        expect(report.ranking.map((r) => r.wins)).toEqual(['some', 'some']);

        for (const route of report.routes) {
            expect(route.best.entry?.portal.name).toBe(
                route.target.x === 100 ? 'west' : 'east',
            );
        }
    });

    it('ranks the other side and says who is out of reach', () => {
        const source = portal('overworld', [800, 64, 1600], [801, 64, 1600]);
        const home = portal('nether', [99, 64, 200], [100, 64, 200], 3, 'home');
        const near = portal(
            'nether',
            [105, 64, 205],
            [106, 64, 205],
            3,
            'near',
        );
        const away = portal(
            'nether',
            [130, 64, 200],
            [131, 64, 200],
            3,
            'away',
        );
        const report = linkReport(source, [source, away, near, home]);

        expect(report.ranking.map((r) => r.portal.name)).toEqual([
            'home',
            'near',
            'away',
        ]);
        expect(report.ranking.map((r) => r.wins)).toEqual([
            'all',
            'none',
            'none',
        ]);
        expect(report.ranking[2].inRange).toBe('none');
        expect(report.ranking[2].outsideBy).toBe(14);
        expect(report.createsNew).toBe('none');
    });

    it('notices when nothing is in reach and a portal gets built', () => {
        const source = portal('overworld', [800, 64, 1600], [801, 64, 1600]);
        const report = linkReport(source, [source]);

        expect(report.createsNew).toBe('all');
        expect(report.winners).toEqual([]);
    });
});

describe('summarize', () => {
    it('calls a pair that always finds each other paired', () => {
        const over = portal('overworld', [800, 64, 1600], [801, 64, 1600]);
        const under = portal('nether', [99, 64, 200], [100, 64, 200]);
        const [a, b] = summarize([over, under]);

        expect(a.status).toBe('paired');
        expect(b.status).toBe('paired');
    });

    it('catches a one-way link', () => {
        // Two Overworld portals 40 blocks apart share one Nether portal; it
        // can only lead back to one of them.
        const a = portal('overworld', [0, 64, 0], [1, 64, 0], 3, 'a');
        const b = portal('overworld', [40, 64, 0], [41, 64, 0], 3, 'b');
        const shared = portal('nether', [0, 64, 0], [1, 64, 0], 3, 'shared');
        const result = summarize([a, b, shared]);
        const byName = new Map(result.map((s) => [s.portal.name, s]));

        expect(byName.get('a')?.status).toBe('paired');
        expect(byName.get('b')?.status).toBe('one-way');
        expect(
            byName.get('b')?.returns[0].elsewhere.map((p) => p.name),
        ).toEqual(['a']);
    });
});

describe('the way back', () => {
    it('can miss the portal you came from even when built right on top of it', () => {
        // The Nether portal covers the very block the Overworld portal leads
        // to, but the way back searches from a 12 by 14 patch around 8 times
        // its position, and from the far corner of that patch a portal only
        // 24 blocks along is nearer.
        const a = portal('overworld', [0, 64, 0], [1, 64, 0], 3, 'a');
        const b = portal('overworld', [24, 64, 0], [25, 64, 0], 3, 'b');
        const shared = portal('nether', [0, 64, 0], [1, 64, 0], 3, 'shared');
        const back = linkReport(shared, [a, b, shared]);

        expect(linkReport(a, [a, b, shared]).winners).toEqual([shared]);
        expect(back.winners.map((p) => p.name)).toEqual(['a', 'b']);
        expect(
            back.routes
                .filter((r) => r.best.entry?.portal === b)
                .map((r) => r.target.x),
        ).toEqual(Array(14).fill(13));
    });
});

describe('idealPartner', () => {
    it('centres the Nether partner on an eighth of the Overworld portal', () => {
        const ideal = idealPartner(
            portal('overworld', [800, 64, 1600], [801, 64, 1600]),
        );

        expect(ideal.dimension).toBe('nether');
        expect(ideal.first).toEqual({ x: 99, y: 64, z: 200 });
        expect(ideal.last).toEqual({ x: 100, y: 64, z: 200 });
    });

    it('centres the Overworld partner on eight times the Nether portal', () => {
        const ideal = idealPartner(
            portal('nether', [99, 64, 200], [100, 64, 200]),
        );

        expect(ideal.first).toEqual({ x: 799, y: 64, z: 1604 });
        expect(ideal.last).toEqual({ x: 800, y: 64, z: 1604 });
    });

    it('keeps the partner inside the world, and says what it wanted', () => {
        const ideal = idealPartner(
            portal('overworld', [0, -60, 0], [1, -60, 0]),
        );

        expect(ideal.first.y).toBe(0);
        expect(ideal.wantedY).toBe(-60);
    });

    it('can turn the partner sideways', () => {
        const ideal = idealPartner(
            portal('overworld', [800, 64, 1600], [801, 64, 1600]),
            { axis: 'z', width: 2, height: 3 },
        );

        expect(ideal.first).toEqual({ x: 100, y: 64, z: 199 });
        expect(ideal.last).toEqual({ x: 100, y: 64, z: 200 });
    });
});

describe('PlacementTester', () => {
    const base = portal(
        'overworld',
        [800, 64, 1600],
        [801, 64, 1600],
        3,
        'base',
    );
    const farm = portal(
        'overworld',
        [880, 64, 1600],
        [881, 64, 1600],
        3,
        'farm',
    );
    const farmBelow = portal(
        'nether',
        [109, 64, 200],
        [110, 64, 200],
        3,
        'farm',
    );

    it('finds the ideal spot good and a far one useless', () => {
        const tester = new PlacementTester(base, [base, farm, farmBelow], null);
        const ideal = idealPartner(base);

        expect(tester.check(ideal).fit).toBe('good');
        expect(
            tester.check(placementAt('nether', base, { x: 130, y: 64, z: 200 }))
                .fit,
        ).toBe('fails');
    });

    it('says when a spot would take over another portal', () => {
        // The shed is 40 blocks from the base and has no Nether portal yet,
        // so today it would get one built. The base's partner is within its
        // reach, so building that changes where the shed goes.
        const shed = portal(
            'overworld',
            [840, 64, 1600],
            [841, 64, 1600],
            3,
            'shed',
        );
        const tester = new PlacementTester(base, [base, shed], null);
        const check = tester.check(idealPartner(base));

        expect(check.fit).toBe('disturbs');
        expect(check.disturbed.map((p) => p.name)).toEqual(['shed']);
    });

    it('does not count a portal that follows the one being moved', () => {
        // A hub: both Overworld portals use one Nether portal. Moving it a
        // block changes nothing for the other one, which still goes to it.
        const hub = portal('nether', [104, 64, 200], [105, 64, 200], 3, 'hub');
        const tester = new PlacementTester(base, [base, farm, hub], hub);
        const check = tester.check(
            placementAt('nether', base, { x: 105, y: 64, z: 200 }),
        );

        expect(check.disturbed).toEqual([]);
    });

    it('maps the spots around the ideal one', () => {
        const tester = new PlacementTester(base, [base, farm, farmBelow], null);
        const ideal = idealPartner(base);
        const grid = placementGrid(tester, base, ideal.first, 4);

        expect(grid.size).toBe(9);
        expect(grid.fits).toHaveLength(81);
        expect(grid.fits[4 * 9 + 4]).toBe('good');
        expect(grid.corner).toEqual({ x: 95, y: 64, z: 196 });
    });
});

describe('formatFeet', () => {
    it('shows three places, like F3, and no negative zero', () => {
        expect(formatFeet(1599.70001)).toBe('1599.700');
        expect(formatFeet(-0.0000001)).toBe('0.000');
    });
});

describe('routeDiagram', () => {
    it('lays the portal across the page with its frame either side', () => {
        const source = portal('overworld', [807, 64, 0], [808, 64, 0]);
        const diagram = routeDiagram(linkReport(source, [source]));

        expect(diagram.along).toBe('x');
        expect(diagram.left).toBe(806);
        expect(diagram.top).toBe(-1);
        expect(diagram.width).toBe(4);
        expect(diagram.height).toBe(3);
        expect(diagram.portal).toEqual({ x: 1, y: 1, width: 2, height: 1 });
        expect(diagram.obsidian.map((b) => b.x)).toEqual([0, 3]);
        // Two steps along (X 100 and 101), and two across: Z 0 is a
        // multiple of 8, so stepping in from the north side rounds to -1.
        expect(diagram.cells).toHaveLength(4);
        expect(diagram.cells.map((c) => c.route.target.z)).toEqual([
            -1, -1, 0, 0,
        ]);
        expect(diagram.cells[0].x).toBeCloseTo(1.3);
        expect(diagram.cells[0].width).toBeCloseTo(0.7);
        expect(diagram.cells[1].x).toBeCloseTo(2);
        expect(diagram.cells[0].y).toBeCloseTo(0.70001);
        expect(diagram.cells[0].height).toBeCloseTo(0.29999);
    });

    it('turns a north-south portal on its side', () => {
        const source = portal('nether', [5, 64, 10], [5, 64, 11]);
        const diagram = routeDiagram(linkReport(source, [source]));

        expect(diagram.along).toBe('z');
        expect(diagram.left).toBe(9);
        expect(diagram.top).toBe(4);
        // 12 by 14 spots, Z running across the page.
        expect(diagram.cells).toHaveLength(14 * 12);
        expect(diagram.cells[0].width).toBeCloseTo(0.075);
    });
});

describe('listValues and coordinatesIn', () => {
    it('reads the way people write them', () => {
        expect(listValues([100])).toBe('100');
        expect(listValues([199, 200])).toBe('199 or 200');
        expect(listValues([794, 795, 796])).toBe('794 to 796');
        expect(coordinatesIn('Targeted Block: 100, 64, -200')).toEqual([
            100, 64, -200,
        ]);
        expect(coordinatesIn('/tp @s 12.5 70 -3')).toEqual([12.5, 70, -3]);
    });
});

describe('the advice on the page', () => {
    it('lets portals 24 blocks apart have their own partners three apart', () => {
        const a = portal('overworld', [0, 64, 0], [1, 64, 0], 3, 'a');
        const b = portal('overworld', [24, 64, 0], [25, 64, 0], 3, 'b');
        const placedA = idealPartner(a);
        const placedB = idealPartner(b);
        const aBelow = portal(
            'nether',
            [placedA.first.x, placedA.first.y, placedA.first.z],
            [placedA.last.x, placedA.last.y, placedA.last.z],
            3,
            'a below',
        );
        const bBelow = portal(
            'nether',
            [placedB.first.x, placedB.first.y, placedB.first.z],
            [placedB.last.x, placedB.last.y, placedB.last.z],
            3,
            'b below',
        );

        expect(placedA.first.x).toBe(-1);
        expect(placedB.first.x).toBe(2);
        expect(summarize([a, b, aBelow, bBelow]).map((s) => s.status)).toEqual([
            'paired',
            'paired',
            'paired',
            'paired',
        ]);
    });

    it('reaches 128 blocks from each spot on the way back, and no further', () => {
        // The way back from X 0-1 starts anywhere from X 2 to 13.
        const below = portal('nether', [0, 64, 0], [1, 64, 0]);
        const edge = portal('overworld', [131, 64, 0], [132, 64, 0]);
        const beyond = portal('overworld', [142, 64, 0], [143, 64, 0]);

        expect(linkReport(below, [below, edge]).ranking[0].inRange).toBe(
            'some',
        );

        const missed = linkReport(below, [below, beyond]).ranking[0];

        expect(missed.inRange).toBe('none');
        expect(missed.outsideBy).toBe(1);
    });
});

describe('moveEnds', () => {
    const spec = (
        dimension: Dimension,
        first: [number, number, number],
        last: [number, number, number],
        height = 3,
    ): PortalSpec => ({
        id: 'moving',
        name: 'Moving',
        dimension,
        first: { x: first[0], y: first[1], z: first[2] },
        last: { x: last[0], y: last[1], z: last[2] },
        height,
    });
    const home = spec('overworld', [200, 70, -150], [201, 70, -150]);

    it('moves both ends one block, with north at negative Z', () => {
        expect(moveEnds(home, 'north')).toEqual({
            first: { x: 200, y: 70, z: -151 },
            last: { x: 201, y: 70, z: -151 },
        });
        expect(moveEnds(home, 'south')?.first.z).toBe(-149);
        expect(moveEnds(home, 'east')).toEqual({
            first: { x: 201, y: 70, z: -150 },
            last: { x: 202, y: 70, z: -150 },
        });
        expect(moveEnds(home, 'west')?.last.x).toBe(200);
        expect(moveEnds(home, 'up')?.first.y).toBe(71);
        expect(moveEnds(home, 'down')?.last.y).toBe(69);
    });

    it('needs every coordinate, as a whole number', () => {
        expect(
            moveEnds({ ...home, last: { ...home.last, z: NaN } }, 'east'),
        ).toBeNull();
        expect(
            moveEnds({ ...home, first: { ...home.first, x: 200.5 } }, 'up'),
        ).toBeNull();
    });

    it('keeps the frame inside the build height', () => {
        // Overworld: obsidian from -64, and the top of a 3-tall frame at 319
        // puts the obsidian at 315 at most.
        expect(
            moveEnds(spec('overworld', [0, -64, 0], [1, -64, 0]), 'down'),
        ).toBeNull();
        expect(
            moveEnds(spec('overworld', [0, -63, 0], [1, -63, 0]), 'down')?.first
                .y,
        ).toBe(-64);
        expect(
            moveEnds(spec('overworld', [0, 315, 0], [1, 315, 0]), 'up'),
        ).toBeNull();
        expect(
            moveEnds(spec('overworld', [0, 314, 0], [1, 314, 0]), 'up')?.first
                .y,
        ).toBe(315);

        // The Nether stops at 255, so a 5-tall opening leaves 249.
        expect(
            moveEnds(spec('nether', [0, 249, 0], [1, 249, 0], 5), 'up'),
        ).toBeNull();
        expect(
            moveEnds(spec('nether', [0, 248, 0], [1, 248, 0], 5), 'up')?.first
                .y,
        ).toBe(249);

        // Sideways moves are not limited by height.
        expect(
            moveEnds(spec('overworld', [0, -64, 0], [1, -64, 0]), 'north'),
        ).not.toBeNull();
    });

    it('assumes the smallest opening while the height is unreadable', () => {
        expect(
            moveEnds(spec('overworld', [0, 314, 0], [1, 314, 0], NaN), 'up'),
        ).not.toBeNull();
        expect(
            moveEnds(spec('overworld', [0, 315, 0], [1, 315, 0], 40), 'up'),
        ).toBeNull();
    });
});

describe('copyName', () => {
    it('numbers copies from the original name', () => {
        expect(copyName('Farm', ['Farm'])).toBe('Farm (copy)');
        expect(copyName('Farm', ['Farm', 'Farm (copy)'])).toBe('Farm (copy 2)');
        expect(copyName('Farm (copy)', ['Farm', 'Farm (copy)'])).toBe(
            'Farm (copy 2)',
        );
        expect(
            copyName('Farm (copy 2)', ['Farm', 'Farm (copy)', 'Farm (copy 2)']),
        ).toBe('Farm (copy 3)');
    });

    it('fills the first free number and names a blank one', () => {
        expect(copyName('Farm', ['Farm', 'Farm (copy 2)'])).toBe('Farm (copy)');
        expect(copyName('  ', [])).toBe('Unnamed (copy)');
    });
});
