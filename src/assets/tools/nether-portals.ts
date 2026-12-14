/**
 * Nether portal linking, as Java Edition actually does it.
 *
 * Every rule here was read out of the game's own code (Java Edition 26.3,
 * which ships with readable names), because what gets repeated online is
 * often a version or two out of date, or a guess:
 *
 * - The game uses the position of the entity going through, not of the
 *   portal. X and Z are multiplied by 1/8 going to the Nether or by 8 coming
 *   back, then each is rounded down. Y is used as it is. (NetherPortalBlock.
 *   getPortalDestination, WorldBorder.clampToBounds, BlockPos.containing.)
 * - Every portal block counts, not just the bottom of each column: all of the
 *   block's states are registered as the nether_portal point of interest.
 * - It considers the portal blocks whose X and Z are both within 16 (going to
 *   the Nether) or 128 (going to the Overworld) of that spot, at any height.
 *   That is a square, not a circle. (PoiManager.getInSquare.)
 * - The closest by straight-line distance wins, measured between whole block
 *   coordinates, Y included. A tie goes to the lower block; a tie at the same
 *   height falls to storage order, which nothing here can predict.
 *   (PortalForcer.findClosestPortalPosition, Vec3i.distSqr.)
 * - A player counts as inside a portal block when any part of their hitbox,
 *   shrunk by 0.00001, overlaps the block's whole cube - not just the thin
 *   purple sheet. (Entity.checkInsideBlocks; NetherPortalBlock leaves
 *   getEntityInsideCollisionShape at its full-block default.)
 *
 * No link is ever stored. The search runs afresh on every trip, which is why
 * building or breaking a portal somewhere else can change where an old one
 * goes.
 */

export type Dimension = 'overworld' | 'nether';
export type Axis = 'x' | 'z';
export type Share = 'all' | 'some' | 'none';

export interface Coordinates {
    x: number;
    y: number;
    z: number;
}

export interface DimensionRules {
    label: string;
    /** DimensionType.coordinateScale. */
    scale: number;
    /** How far the search reaches when arriving in this dimension. */
    searchRadius: number;
    minY: number;
    maxY: number;
}

export const DIMENSIONS: Record<Dimension, DimensionRules> = {
    overworld: {
        label: 'Overworld',
        scale: 1,
        searchRadius: 128,
        minY: -64,
        maxY: 319,
    },
    nether: {
        label: 'Nether',
        scale: 8,
        searchRadius: 16,
        minY: 0,
        maxY: 255,
    },
};

/** A player's hitbox is 0.6 wide, so its edge is 0.3 from the middle. */
export const HALF_WIDTH = 0.3;

/**
 * Entity.checkInsideBlocks shrinks the hitbox by this much on every side
 * before asking which blocks it overlaps.
 */
export const INSIDE_MARGIN = 1e-5;

/** The inside of a frame: 2-21 wide and 3-21 tall. */
export const MIN_WIDTH = 2;
export const MAX_WIDTH = 21;
export const MIN_HEIGHT = 3;
export const MAX_HEIGHT = 21;

/** A portal as typed in: the obsidian under each end of the opening. */
export interface PortalSpec {
    id: string;
    name: string;
    dimension: Dimension;
    first: Coordinates;
    last: Coordinates;
    height: number;
}

/** A portal as the game sees it: the portal blocks themselves. */
export interface Portal {
    id: string;
    name: string;
    dimension: Dimension;
    /** The horizontal axis the opening runs along. */
    axis: Axis;
    /** The lowest-coordinate portal block. */
    min: Coordinates;
    /** The highest-coordinate portal block. */
    max: Coordinates;
    width: number;
    height: number;
}

export function otherDimension(dimension: Dimension): Dimension {
    return dimension === 'overworld' ? 'nether' : 'overworld';
}

/** DimensionType.getTeleportationScale: 1/8 into the Nether, 8 out of it. */
export function teleportScale(from: Dimension, to: Dimension): number {
    return DIMENSIONS[from].scale / DIMENSIONS[to].scale;
}

function isWhole(n: number) {
    return Number.isInteger(n);
}

/**
 * Turns the two obsidian blocks into a portal, or explains why they do not
 * make one.
 */
export function readPortal(spec: PortalSpec): {
    portal: Portal | null;
    problems: string[];
} {
    const problems: string[] = [];
    const values = [
        spec.first.x,
        spec.first.y,
        spec.first.z,
        spec.last.x,
        spec.last.y,
        spec.last.z,
    ];

    if (values.some((n) => typeof n !== 'number' || Number.isNaN(n))) {
        return {
            portal: null,
            problems: ['Fill in X, Y and Z for both obsidian blocks.'],
        };
    }

    if (!values.every(isWhole)) {
        problems.push(
            'Block coordinates are whole numbers. Use the "Targeted Block" line from F3, not your own position.',
        );
    }

    if (
        !isWhole(spec.height) ||
        spec.height < MIN_HEIGHT ||
        spec.height > MAX_HEIGHT
    ) {
        problems.push(
            `The opening is ${MIN_HEIGHT} to ${MAX_HEIGHT} blocks tall.`,
        );
    }

    if (spec.first.y !== spec.last.y) {
        problems.push('Both obsidian blocks have to be at the same Y.');
    }

    const sameX = spec.first.x === spec.last.x;
    const sameZ = spec.first.z === spec.last.z;
    let axis: Axis = 'x';

    if (sameX && sameZ) {
        problems.push(
            'Those are the same block. Enter the obsidian under each end of the opening; a portal is at least two blocks wide.',
        );
    } else if (!sameX && !sameZ) {
        problems.push(
            'The two blocks have to be in a straight line, so either X or Z should be the same for both.',
        );
    } else {
        axis = sameZ ? 'x' : 'z';
    }

    const width = Math.abs(spec.last[axis] - spec.first[axis]) + 1;

    if (!problems.length && width > MAX_WIDTH) {
        problems.push(
            `That is ${width} blocks wide, and a portal can be at most ${MAX_WIDTH}.`,
        );
    }

    if (problems.length) {
        return { portal: null, problems };
    }

    const bottom = spec.first.y + 1;

    return {
        portal: {
            id: spec.id,
            name: spec.name,
            dimension: spec.dimension,
            axis,
            min: {
                x: Math.min(spec.first.x, spec.last.x),
                y: bottom,
                z: Math.min(spec.first.z, spec.last.z),
            },
            max: {
                x: Math.max(spec.first.x, spec.last.x),
                y: bottom + spec.height - 1,
                z: Math.max(spec.first.z, spec.last.z),
            },
            width,
            height: spec.height,
        },
        problems,
    };
}

/** The axis that is not the portal's; the one you walk along to go in. */
export function acrossAxis(axis: Axis): Axis {
    return axis === 'x' ? 'z' : 'x';
}

/** A stretch of one coordinate, both ends included. */
export interface Span {
    from: number;
    to: number;
}

/** Everywhere a player's feet can be while the portal has hold of them. */
export interface StandingArea {
    x: Span;
    z: Span;
    /** Standing on the bottom obsidian puts the feet at this Y exactly. */
    y: number;
}

export function standingArea(portal: Portal): StandingArea {
    const along = portal.axis;
    const across = acrossAxis(along);
    // The frame's obsidian stops the hitbox, so along the opening the feet
    // stay a half width in from each side.
    const alongSpan = {
        from: portal.min[along] + HALF_WIDTH,
        to: portal.max[along] + 1 - HALF_WIDTH,
    };
    // Across it nothing stops you, and the hitbox only has to overlap the
    // block's cube, so the feet can be most of a half width outside it on
    // either side. (Strictly the ends are open, but no multiple of 1/8 lands
    // on them, so it makes no difference to any result.)
    const reach = HALF_WIDTH - INSIDE_MARGIN;
    const acrossSpan = {
        from: portal.min[across] - reach,
        to: portal.max[across] + 1 + reach,
    };

    return {
        x: along === 'x' ? alongSpan : acrossSpan,
        z: along === 'z' ? alongSpan : acrossSpan,
        y: portal.min.y,
    };
}

/**
 * One destination coordinate along one axis, and the stretch of feet
 * positions that round to it.
 */
export interface Step {
    value: number;
    from: number;
    to: number;
    /** False when `to` belongs to the next step instead. */
    toIncluded: boolean;
}

export function steps(span: Span, scale: number): Step[] {
    const first = Math.floor(span.from * scale);
    const last = Math.floor(span.to * scale);
    const result: Step[] = [];

    for (let value = first; value <= last; value += 1) {
        const edge = (value + 1) / scale;
        const toIncluded = span.to < edge;

        result.push({
            value,
            from: Math.max(span.from, value / scale),
            to: toIncluded ? span.to : edge,
            toIncluded,
        });
    }

    return result;
}

/** The portal block of `portal` nearest to `target`. */
export function nearestBlock(portal: Portal, target: Coordinates): Coordinates {
    const clamp = (n: number, low: number, high: number) =>
        Math.min(Math.max(n, low), high);

    return {
        x: clamp(target.x, portal.min.x, portal.max.x),
        y: clamp(target.y, portal.min.y, portal.max.y),
        z: clamp(target.z, portal.min.z, portal.max.z),
    };
}

export function distanceSquared(a: Coordinates, b: Coordinates) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = a.z - b.z;

    return dx * dx + dy * dy + dz * dz;
}

/**
 * How many blocks `block` is outside the search square around `target`, or
 * zero when it is inside.
 */
export function outsideBy(
    block: Coordinates,
    target: Coordinates,
    radius: number,
) {
    return Math.max(
        0,
        Math.abs(block.x - target.x) - radius,
        Math.abs(block.z - target.z) - radius,
    );
}

/** How one portal fares in one search. */
export interface Entry {
    portal: Portal;
    block: Coordinates;
    distanceSquared: number;
    inRange: boolean;
}

export function entry(
    portal: Portal,
    target: Coordinates,
    radius: number,
): Entry {
    // Every block of a portal is in the running, but its nearest block is the
    // only one that can matter: the box is convex, so nothing else in it is as
    // close, and that block is the first in the portal to come into range.
    const block = nearestBlock(portal, target);

    return {
        portal,
        block,
        distanceSquared: distanceSquared(block, target),
        inRange: outsideBy(block, target, radius) === 0,
    };
}

/** Negative when `a` is chosen over `b`. */
export function compareEntries(a: Entry, b: Entry) {
    return a.distanceSquared - b.distanceSquared || a.block.y - b.block.y;
}

/** The result of one search. */
export interface Best {
    /** Null when nothing is in range and the game builds a new portal. */
    entry: Entry | null;
    /** Other portals that are exactly as good. */
    tied: Entry[];
}

export const NOTHING: Best = { entry: null, tied: [] };

/** Puts one more portal into an existing search. */
export function challenge(best: Best, next: Entry): Best {
    if (!next.inRange) {
        return best;
    }

    if (!best.entry) {
        return { entry: next, tied: [] };
    }

    const order = compareEntries(next, best.entry);

    if (order < 0) {
        return { entry: next, tied: [] };
    }

    if (order === 0) {
        return { entry: best.entry, tied: [...best.tied, next] };
    }

    return best;
}

export function search(
    target: Coordinates,
    portals: Portal[],
    radius: number,
): Best {
    let best = NOTHING;

    for (const portal of portals) {
        best = challenge(best, entry(portal, target, radius));
    }

    return best;
}

/** One way through a portal: where you stand, and where that takes you. */
export interface Route {
    target: Coordinates;
    x: Step;
    z: Step;
    best: Best;
}

/** How one portal in the other dimension does across all the routes. */
export interface Ranked {
    portal: Portal;
    /** Its nearest block to the search spot from the middle of the portal. */
    nearest: Coordinates;
    closest: number;
    farthest: number;
    inRange: Share;
    wins: Share;
    /** How far it misses the search area from its best route; 0 if it doesn't. */
    outsideBy: number;
}

export interface LinkReport {
    portal: Portal;
    to: Dimension;
    scale: number;
    radius: number;
    area: StandingArea;
    xSteps: Step[];
    zSteps: Step[];
    /** Row by row: every x step for the first z step, then the next. */
    routes: Route[];
    /** The search spot from the middle of the portal. */
    middle: Coordinates;
    ranking: Ranked[];
    /** Every portal some route leads to, best first. */
    winners: Portal[];
    /** Whether some routes find nothing and so build a new portal. */
    createsNew: Share;
    /** Whether some routes end in a tie the game breaks unpredictably. */
    tie: boolean;
}

function share(count: number, total: number): Share {
    return count === 0 ? 'none' : count === total ? 'all' : 'some';
}

/** The portal a route leads to, unless the result is uncertain. */
export function sureWinner(best: Best): Portal | null {
    return best.entry && !best.tied.length ? best.entry.portal : null;
}

export function routesFrom(
    portal: Portal,
    portals: Portal[],
): {
    to: Dimension;
    scale: number;
    radius: number;
    area: StandingArea;
    xSteps: Step[];
    zSteps: Step[];
    routes: Route[];
} {
    const to = otherDimension(portal.dimension);
    const scale = teleportScale(portal.dimension, to);
    const radius = DIMENSIONS[to].searchRadius;
    const area = standingArea(portal);
    const xSteps = steps(area.x, scale);
    const zSteps = steps(area.z, scale);
    const destinations = portals.filter((p) => p.dimension === to);
    const routes: Route[] = [];

    for (const z of zSteps) {
        for (const x of xSteps) {
            const target = { x: x.value, y: area.y, z: z.value };

            routes.push({
                target,
                x,
                z,
                best: search(target, destinations, radius),
            });
        }
    }

    return { to, scale, radius, area, xSteps, zSteps, routes };
}

export function linkReport(portal: Portal, portals: Portal[]): LinkReport {
    const found = routesFrom(portal, portals);
    const { to, scale, radius, area, routes } = found;
    const middle = {
        x: Math.floor(((area.x.from + area.x.to) / 2) * scale),
        y: area.y,
        z: Math.floor(((area.z.from + area.z.to) / 2) * scale),
    };
    const ranking: Ranked[] = [];

    for (const other of portals.filter((p) => p.dimension === to)) {
        let closest = Infinity;
        let farthest = 0;
        let inRange = 0;
        let wins = 0;
        let missedBy = Infinity;

        for (const route of routes) {
            const e = entry(other, route.target, radius);
            const distance = Math.sqrt(e.distanceSquared);

            closest = Math.min(closest, distance);
            farthest = Math.max(farthest, distance);
            missedBy = Math.min(
                missedBy,
                outsideBy(e.block, route.target, radius),
            );

            if (e.inRange) {
                inRange += 1;
            }

            if (sureWinner(route.best) === other) {
                wins += 1;
            }
        }

        ranking.push({
            portal: other,
            nearest: nearestBlock(other, middle),
            closest,
            farthest,
            inRange: share(inRange, routes.length),
            wins: share(wins, routes.length),
            outsideBy: missedBy,
        });
    }

    // The order the game would put them in from the middle of the portal,
    // with anything it never considers at the end, nearest first.
    const middleEntries = new Map(
        ranking.map((r) => [r.portal, entry(r.portal, middle, radius)]),
    );
    ranking.sort((a, b) => {
        const inA = a.inRange !== 'none';
        const inB = b.inRange !== 'none';

        if (inA !== inB) {
            return inA ? -1 : 1;
        }

        if (!inA) {
            return a.closest - b.closest;
        }

        const ea = middleEntries.get(a.portal) as Entry;
        const eb = middleEntries.get(b.portal) as Entry;

        if (ea.inRange !== eb.inRange) {
            return ea.inRange ? -1 : 1;
        }

        return compareEntries(ea, eb) || a.closest - b.closest;
    });

    const winners = ranking
        .filter((r) =>
            routes.some(
                (route) =>
                    route.best.entry?.portal === r.portal ||
                    route.best.tied.some((t) => t.portal === r.portal),
            ),
        )
        .map((r) => r.portal);

    return {
        portal,
        ...found,
        middle,
        ranking,
        winners,
        createsNew: share(
            routes.filter((r) => !r.best.entry).length,
            routes.length,
        ),
        tie: routes.some((r) => r.best.tied.length > 0),
    };
}

/** How much of the standing area a set of routes covers, from 0 to 1. */
export function areaShare(report: LinkReport, routes: Route[]) {
    const size = (s: { from: number; to: number }) => s.to - s.from;
    const total = size(report.area.x) * size(report.area.z);

    return routes.reduce((sum, r) => sum + size(r.x) * size(r.z), 0) / total;
}

export type Status = 'paired' | 'one-way' | 'split' | 'none';

export interface Summary {
    portal: Portal;
    report: LinkReport;
    /** Where it leads back to from each of the portals it leads to. */
    returns: { portal: Portal; back: Share; elsewhere: Portal[] }[];
    status: Status;
}

/** Where every portal goes, and whether it comes back. */
export function summarize(portals: Portal[]): Summary[] {
    const reports = new Map(portals.map((p) => [p, linkReport(p, portals)]));

    return portals.map((portal) => {
        const report = reports.get(portal) as LinkReport;
        const returns = report.winners.map((other) => {
            const back = reports.get(other) as LinkReport;
            const home = back.routes.filter(
                (r) => sureWinner(r.best) === portal,
            ).length;
            const elsewhere = back.winners.filter((p) => p !== portal);

            return {
                portal: other,
                back: share(home, back.routes.length),
                elsewhere,
            };
        });
        let status: Status;

        if (report.createsNew === 'all') {
            status = 'none';
        } else if (
            report.winners.length !== 1 ||
            report.tie ||
            report.createsNew !== 'none'
        ) {
            status = 'split';
        } else {
            status = returns[0].back === 'all' ? 'paired' : 'one-way';
        }

        return { portal, report, returns, status };
    });
}

/** Where to put a portal, in the same terms it is typed in. */
export interface Placement {
    dimension: Dimension;
    axis: Axis;
    width: number;
    height: number;
    /** The obsidian under the low-coordinate end of the opening. */
    first: Coordinates;
    /** The obsidian under the high-coordinate end. */
    last: Coordinates;
}

export interface Shape {
    axis: Axis;
    width: number;
    height: number;
}

export function placementAt(
    dimension: Dimension,
    shape: Shape,
    first: Coordinates,
): Placement {
    return {
        dimension,
        axis: shape.axis,
        width: shape.width,
        height: shape.height,
        first,
        last: {
            ...first,
            [shape.axis]: first[shape.axis] + shape.width - 1,
        },
    };
}

export function placementToPortal(
    placement: Placement,
    id: string,
    name: string,
): Portal {
    return {
        id,
        name,
        dimension: placement.dimension,
        axis: placement.axis,
        min: { ...placement.first, y: placement.first.y + 1 },
        max: { ...placement.last, y: placement.last.y + placement.height },
        width: placement.width,
        height: placement.height,
    };
}

/** The highest obsidian Y that leaves room for the frame's top. */
export function highestObsidian(dimension: Dimension, height: number) {
    return DIMENSIONS[dimension].maxY - height - 1;
}

export function clampObsidianY(
    dimension: Dimension,
    y: number,
    height: number,
) {
    return Math.min(
        Math.max(y, DIMENSIONS[dimension].minY),
        highestObsidian(dimension, height),
    );
}

/** The six ways a portal can be nudged, one block at a time. */
export type Direction = 'north' | 'south' | 'east' | 'west' | 'up' | 'down';

/**
 * One block in each direction. North is towards negative Z and east towards
 * positive X; F3 shows the same under "Facing".
 */
export const DIRECTIONS: Record<Direction, Coordinates> = {
    north: { x: 0, y: 0, z: -1 },
    south: { x: 0, y: 0, z: 1 },
    east: { x: 1, y: 0, z: 0 },
    west: { x: -1, y: 0, z: 0 },
    up: { x: 0, y: 1, z: 0 },
    down: { x: 0, y: -1, z: 0 },
};

/**
 * Both obsidian blocks one block over, or null when that cannot be worked
 * out: a coordinate is missing or not whole, or the frame would leave the
 * dimension's build height. The opening height only sets the ceiling; when
 * it is not filled in yet, the smallest portal is assumed.
 */
export function moveEnds(
    spec: PortalSpec,
    direction: Direction,
): { first: Coordinates; last: Coordinates } | null {
    const ends = [spec.first, spec.last];

    if (!ends.every((c) => isWhole(c.x) && isWhole(c.y) && isWhole(c.z))) {
        return null;
    }

    const step = DIRECTIONS[direction];
    const [first, last] = ends.map((c) => ({
        x: c.x + step.x,
        y: c.y + step.y,
        z: c.z + step.z,
    }));

    if (step.y) {
        const height =
            isWhole(spec.height) &&
            spec.height >= MIN_HEIGHT &&
            spec.height <= MAX_HEIGHT
                ? spec.height
                : MIN_HEIGHT;
        const low = Math.min(first.y, last.y);
        const high = Math.max(first.y, last.y);

        if (
            (step.y < 0 && low < DIMENSIONS[spec.dimension].minY) ||
            (step.y > 0 && high > highestObsidian(spec.dimension, height))
        ) {
            return null;
        }
    }

    return { first, last };
}

/**
 * The partner that lines up with `portal`: its middle at the scaled middle
 * of this one, and its floor at the same height, so that both searches start
 * right on top of it.
 */
export function idealPartner(
    portal: Portal,
    shape: Shape = portal,
): Placement & { wantedY: number } {
    const to = otherDimension(portal.dimension);
    const scale = teleportScale(portal.dimension, to);
    const middle = {
        x: ((portal.min.x + portal.max.x + 1) / 2) * scale,
        z: ((portal.min.z + portal.max.z + 1) / 2) * scale,
    };
    const across = acrossAxis(shape.axis);
    const wantedY = portal.min.y - 1;
    const first = {
        x: 0,
        y: clampObsidianY(to, wantedY, shape.height),
        z: 0,
    };

    // Centre the opening on the middle along its length; across it, use the
    // block the middle falls in.
    first[shape.axis] = Math.round(middle[shape.axis] - shape.width / 2);
    first[across] = Math.floor(middle[across]);

    return { ...placementAt(to, shape, first), wantedY };
}

export type Fit = 'good' | 'disturbs' | 'partial' | 'fails';

export interface PlacementCheck {
    fit: Fit;
    /** Going from the source portal, how much of it reaches the new spot. */
    forward: Share;
    /** Coming back from the new spot, how much of it reaches the source. */
    back: Share;
    /** Other portals whose destinations would change. */
    disturbed: Portal[];
}

function fitOf(forward: Share, back: Share, disturbed: number): Fit {
    if (forward === 'none' || back === 'none') {
        return 'fails';
    }

    if (forward === 'some' || back === 'some') {
        return 'partial';
    }

    return disturbed ? 'disturbs' : 'good';
}

/** What identifies a search result: who wins, and whether it is certain. */
function outcomeKey(best: Best, rename: Map<Portal, string>) {
    if (!best.entry) {
        return 'new';
    }

    const id = (p: Portal) => rename.get(p) ?? p.id;

    return [best.entry, ...best.tied]
        .map((e) => id(e.portal))
        .sort()
        .join('|');
}

export const NEW_PORTAL_ID = 'new-portal';

/**
 * Tries a partner for `source` at many spots at once. `replacing` is the
 * portal being moved there, if any: it is taken out of its old spot, and a
 * portal that used to go to it is not disturbed for going to its new one.
 */
export class PlacementTester {
    readonly source: Portal;
    readonly replacing: Portal | null;
    readonly to: Dimension;
    private readonly toRadius: number;
    private readonly sourceRoutes: { target: Coordinates; best: Best }[];
    private readonly homePortals: Portal[];
    private readonly neighbours: {
        portal: Portal;
        routes: { target: Coordinates; before: string; without: Best }[];
    }[];
    readonly id: string;

    constructor(source: Portal, portals: Portal[], replacing: Portal | null) {
        this.source = source;
        this.replacing = replacing;
        this.to = otherDimension(source.dimension);
        this.toRadius = DIMENSIONS[this.to].searchRadius;
        this.id = replacing ? replacing.id : NEW_PORTAL_ID;
        const noRenames = new Map<Portal, string>();

        const others = portals.filter(
            (p) => p.dimension === this.to && p !== replacing,
        );
        this.sourceRoutes = routesFrom(source, others).routes.map((r) => ({
            target: r.target,
            best: r.best,
        }));
        this.homePortals = portals.filter(
            (p) => p.dimension === source.dimension,
        );
        this.neighbours = this.homePortals
            .filter((p) => p !== source)
            .map((portal) => ({
                portal,
                routes: routesFrom(portal, portals).routes.map((r) => ({
                    target: r.target,
                    before: outcomeKey(r.best, noRenames),
                    without: search(r.target, others, this.toRadius),
                })),
            }));
    }

    candidate(placement: Placement): Portal {
        return placementToPortal(
            placement,
            this.id,
            this.replacing ? this.replacing.name : 'New portal',
        );
    }

    check(placement: Placement): PlacementCheck {
        const candidate = this.candidate(placement);
        const rename = new Map([[candidate, this.id]]);
        let forward = 0;

        for (const route of this.sourceRoutes) {
            const best = challenge(
                route.best,
                entry(candidate, route.target, this.toRadius),
            );

            if (sureWinner(best) === candidate) {
                forward += 1;
            }
        }

        let back = 0;
        const backRoutes = routesFrom(candidate, this.homePortals).routes;

        for (const route of backRoutes) {
            if (sureWinner(route.best) === this.source) {
                back += 1;
            }
        }

        const disturbed: Portal[] = [];

        for (const neighbour of this.neighbours) {
            const changed = neighbour.routes.some((route) => {
                const after = challenge(
                    route.without,
                    entry(candidate, route.target, this.toRadius),
                );

                return outcomeKey(after, rename) !== route.before;
            });

            if (changed) {
                disturbed.push(neighbour.portal);
            }
        }

        const forwardShare = share(forward, this.sourceRoutes.length);
        const backShare = share(back, backRoutes.length);

        return {
            fit: fitOf(forwardShare, backShare, disturbed.length),
            forward: forwardShare,
            back: backShare,
            disturbed,
        };
    }
}

export interface PlacementGrid {
    /** The obsidian under the low end of the opening, for the top-left cell. */
    corner: Coordinates;
    size: number;
    shape: Shape;
    /** Row by row, north to south, each row west to east. */
    fits: Fit[];
}

/**
 * Tries the partner at every spot within `radius` blocks of `center` (the
 * first obsidian block), at one height.
 */
export function placementGrid(
    tester: PlacementTester,
    shape: Shape,
    center: Coordinates,
    radius: number,
): PlacementGrid {
    const size = radius * 2 + 1;
    const corner = {
        x: center.x - radius,
        y: center.y,
        z: center.z - radius,
    };
    const fits: Fit[] = [];

    for (let row = 0; row < size; row += 1) {
        for (let column = 0; column < size; column += 1) {
            const first = {
                x: corner.x + column,
                y: corner.y,
                z: corner.z + row,
            };

            fits.push(tester.check(placementAt(tester.to, shape, first)).fit);
        }
    }

    return { corner, size, shape, fits };
}

/* Formatting, kept here so the wording can be tested. */

export function formatBlock(c: Coordinates) {
    return `${c.x}, ${c.y}, ${c.z}`;
}

/** Feet positions, to the three places F3 shows. */
export function formatFeet(n: number) {
    // Avoid "-0.000" for a value a hair below zero.
    const text = n.toFixed(3);

    return text === '-0.000' ? '0.000' : text;
}

export function formatDistance(n: number) {
    if (!Number.isFinite(n)) {
        return '-';
    }

    return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/** "800.300 ≤ X < 808.000" */
export function formatStep(axis: 'X' | 'Z', step: Step) {
    return `${formatFeet(step.from)} ≤ ${axis} ${step.toIncluded ? '≤' : '<'} ${formatFeet(step.to)}`;
}

export function describeScale(scale: number) {
    return scale < 1 ? `÷ ${1 / scale}` : `× ${scale}`;
}

export function portalLabel(portal: Portal) {
    return `${portal.name} (${DIMENSIONS[portal.dimension].label})`;
}

/**
 * A name for a copy of `name` that none of `taken` already uses: "Farm
 * (copy)", then "Farm (copy 2)". A copy of a copy counts from the same
 * original rather than piling up "(copy) (copy)".
 */
export function copyName(name: string, taken: string[]) {
    const base = name.trim().replace(/ \(copy(?: \d+)?\)$/, '') || 'Unnamed';
    const used = new Set(taken.map((t) => t.trim()));

    for (let n = 1; ; n += 1) {
        const candidate = `${base} (copy${n === 1 ? '' : ` ${n}`})`;

        if (!used.has(candidate)) {
            return candidate;
        }
    }
}

/* Drawing a portal from above, its length across the page. */

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface RouteDiagram {
    /** The axis drawn left to right; the other is drawn top to bottom. */
    along: Axis;
    across: Axis;
    /** World coordinates of the top-left corner. */
    left: number;
    top: number;
    /** Everything below is in blocks, measured from that corner. */
    width: number;
    height: number;
    cells: (Box & { route: Route })[];
    portal: Box;
    obsidian: Box[];
    area: Box;
}

export function routeDiagram(report: LinkReport): RouteDiagram {
    const { portal, area } = report;
    const along = portal.axis;
    const across = acrossAxis(along);
    // One block of frame either side, and every block the feet can reach.
    const left = portal.min[along] - 1;
    const right = portal.max[along] + 2;
    const top = Math.floor(area[across].from);
    const bottom = Math.ceil(area[across].to);
    const span = (s: { from: number; to: number }, origin: number) => ({
        start: s.from - origin,
        size: s.to - s.from,
    });

    const cells = report.routes.map((route) => {
        const u = span(along === 'x' ? route.x : route.z, left);
        const v = span(along === 'x' ? route.z : route.x, top);

        return { x: u.start, y: v.start, width: u.size, height: v.size, route };
    });
    const row = portal.min[across] - top;
    const u = span(area[along], left);
    const v = span(area[across], top);

    return {
        along,
        across,
        left,
        top,
        width: right - left,
        height: bottom - top,
        cells,
        portal: { x: 1, y: row, width: portal.width, height: 1 },
        obsidian: [
            { x: 0, y: row, width: 1, height: 1 },
            { x: portal.width + 1, y: row, width: 1, height: 1 },
        ],
        area: { x: u.start, y: v.start, width: u.size, height: v.size },
    };
}

/** "99" or "199 or 200" or "794 to 805" */
export function listValues(values: number[]) {
    if (values.length === 1) {
        return String(values[0]);
    }

    if (values.length === 2) {
        return `${values[0]} or ${values[1]}`;
    }

    return `${values[0]} to ${values[values.length - 1]}`;
}

/** Pulls coordinates out of whatever was pasted: F3, /tp, or plain numbers. */
export function coordinatesIn(text: string): number[] {
    return (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
}
