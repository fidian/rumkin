/**
 * Nether portal linking: <nether-portal-linker></nether-portal-linker>
 *
 * Takes the obsidian under each portal in both dimensions, then says where
 * each one leads, whether it comes back, and - for the one you pick - how the
 * other side ranks, which standing spots go where, and where to put a
 * partner. The rules and the arithmetic are in nether-portals.ts; this is
 * only the view over them, plus the list of portals kept in localStorage.
 */
import { component, css, html, type ControllerMetadata } from 'fudgel';
import {
    DIMENSIONS,
    areaShare,
    coordinatesIn,
    copyName,
    describeScale,
    entry,
    formatBlock,
    formatDistance,
    formatFeet,
    formatStep,
    idealPartner,
    listValues,
    moveEnds,
    portalLabel,
    readPortal,
    routeDiagram,
    sureWinner,
    summarize,
    type Direction,
    type Dimension,
    type LinkReport,
    type Placement,
    type Portal,
    type PortalSpec,
    type Route,
    type Summary,
} from './nether-portals.ts';

const STORAGE_KEY = 'rumkin.nether-portals';

/** Pixels per block in the standing diagram. */
const SCALE = 80;

/** One colour per destination, then grey for a new portal, red for a tie. */
const COLORS = [
    '#1b9e77',
    '#d95f02',
    '#7570b3',
    '#e7298a',
    '#66a61e',
    '#e6ab02',
    '#a6761d',
    '#1f78b4',
];
const NEW_COLOR = '#c8c8c8';
const TIE_COLOR = '#ff4040';

/** What the form holds: strings, so a half-typed "-" survives. */
interface Row {
    id: string;
    name: string;
    dimension: Dimension;
    fx: string;
    fy: string;
    fz: string;
    lx: string;
    ly: string;
    lz: string;
    height: string;
    /**
     * Left out of every search, as if it were not built. Rows saved before
     * this existed have no value here, and count, like a new row.
     */
    ignored?: boolean;
}

type Field = Exclude<keyof Row, 'id' | 'dimension' | 'ignored'>;

const MOVES: Direction[] = ['north', 'south', 'east', 'west', 'up', 'down'];

const EXAMPLE: [string, Dimension, number[], number[]][] = [
    ['Home', 'overworld', [200, 70, -150], [201, 70, -150]],
    ['Storage', 'overworld', [248, 64, -150], [249, 64, -150]],
    ['Farm', 'overworld', [287, 64, -150], [288, 64, -150]],
    ['Mine', 'overworld', [-40, 12, 96], [-40, 12, 97]],
    ['Home', 'nether', [24, 70, -19], [25, 70, -19]],
    ['Storage', 'nether', [32, 64, -19], [33, 64, -19]],
    ['Farm', 'nether', [38, 64, -19], [39, 64, -19]],
    ['Mine', 'nether', [-5, 30, 11], [-5, 30, 12]],
    ['Fortress', 'nether', [-9, 15, 8], [-9, 15, 9]],
];

/** For text put into markup by hand. */
function escape(text: string) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function number(text: string) {
    return text.trim() === '' ? NaN : Number(text);
}

function toSpec(row: Row): PortalSpec {
    return {
        id: row.id,
        name: row.name.trim() || 'Unnamed',
        dimension: row.dimension,
        first: { x: number(row.fx), y: number(row.fy), z: number(row.fz) },
        last: { x: number(row.lx), y: number(row.ly), z: number(row.lz) },
        height: number(row.height),
    };
}

function percent(fraction: number) {
    const value = Math.round(fraction * 100);

    // Never call a sliver 0% or nearly everything 100%.
    if (value === 0 && fraction > 0) {
        return 'under 1%';
    }

    if (value === 100 && fraction < 1) {
        return 'over 99%';
    }

    return `${value}%`;
}

function names(portals: Portal[]) {
    const list = portals.map((p) => p.name);

    return list.length < 3
        ? list.join(' and ')
        : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

/** Names with their dimension, for when both sides may share a name. */
function labels(portals: Portal[]) {
    const list = portals.map(portalLabel);

    return list.length < 3
        ? list.join(' and ')
        : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

/** What a route leads to, for a tooltip or a table. */
function routeResult(route: Route) {
    const best = route.best;

    if (!best.entry) {
        return 'nothing in reach, so a new portal';
    }

    const distance = formatDistance(Math.sqrt(best.entry.distanceSquared));

    if (best.tied.length) {
        return `a tie between ${names([best.entry.portal, ...best.tied.map((t) => t.portal)])}, ${distance} away`;
    }

    return `${best.entry.portal.name}, ${distance} away`;
}

interface Group {
    dimension: Dimension;
    label: string;
    addLabel: string;
    rows: (Row & {
        problems: string[];
        /** Which of the six one-block moves can be made right now. */
        moves: Record<Direction, boolean>;
    })[];
}

interface OverviewLine {
    id: string;
    label: string;
    goesTo: string;
    back: string;
    status: string;
    statusText: string;
}

interface Detail {
    title: string;
    from: string;
    to: string;
    feet: string;
    math: string[];
    search: string;
    ideal: string;
    idealNotes: string[];
    ranking: {
        rank: string;
        name: string;
        nearest: string;
        distance: string;
        inRange: string;
        result: string;
        winner: boolean;
    }[];
    verdict: string;
    verdictClass: string;
    notes: string[];
    returns: { text: string; good: boolean }[];
    split: boolean;
    diagram: {
        svg: string;
        alongLabel: string;
        acrossLabel: string;
    } | null;
    legend: { color: string; label: string }[];
    spots: { feet: string; target: string; result: string }[];
}

component(
    'nether-portal-linker',
    {
        style: css`
            :host {
                display: block;
            }

            .portal-row {
                border: 1px solid #347dbe;
                border-radius: 4px;
                margin: 0.6em 0;
                padding: 0.4em 0.6em;
            }

            .portal-row.chosen {
                box-shadow: 0 0 0 2px #347dbe;
            }

            .portal-row.ignored {
                border-color: #999;
                border-style: dashed;
            }

            /* A gap before the ring, or it hides the dashes. */
            .portal-row.ignored.chosen {
                box-shadow:
                    0 0 0 2px white,
                    0 0 0 4px #999;
            }

            .left-out {
                background-color: #eee;
                border-radius: 3px;
                color: #555;
                font-size: 0.85em;
                padding: 0.1em 0.4em;
                white-space: nowrap;
            }

            .adjust summary {
                color: #347dbe;
                cursor: pointer;
                font-size: 0.9em;
                margin-top: 0.3em;
                width: fit-content;
            }

            .adjust-body {
                align-items: center;
                display: flex;
                flex-wrap: wrap;
                gap: 0.6em 2em;
                margin: 0.4em 0 0.2em;
            }

            .include,
            .copy {
                max-width: 22em;
            }

            .include label {
                white-space: normal;
            }

            .mover {
                align-items: center;
                display: flex;
                gap: 1em;
            }

            /* A compass rose of buttons: north at the top, as on a map. */
            .compass {
                display: grid;
                gap: 3px;
                grid-template-columns: repeat(3, 2.9em);
                grid-template-rows: repeat(3, 2.9em);
            }

            .compass .north {
                grid-area: 1 / 2;
            }

            .compass .west {
                grid-area: 2 / 1;
            }

            .compass .east {
                grid-area: 2 / 3;
            }

            .compass .south {
                grid-area: 3 / 2;
            }

            .compass .rose {
                border: 2px solid #347dbe;
                border-radius: 50%;
                grid-area: 2 / 2;
                height: 0.8em;
                place-self: center;
                width: 0.8em;
            }

            .height {
                display: grid;
                gap: 3px;
                grid-template-rows: 2.9em auto 2.9em;
                text-align: center;
                width: 2.9em;
            }

            .compass button,
            .height button {
                align-items: center;
                display: flex;
                flex-direction: column;
                font: inherit;
                justify-content: center;
                line-height: 1.1;
                padding: 0;
            }

            .compass button small,
            .height button small {
                font-size: 0.7em;
            }

            .height .axis {
                font-size: 0.8em;
            }

            .fields {
                align-items: end;
                display: flex;
                flex-wrap: wrap;
                gap: 0.4em 1.2em;
            }

            fieldset {
                border: 0;
                margin: 0;
                padding: 0;
            }

            legend {
                font-size: 0.85em;
                padding: 0;
            }

            label {
                white-space: nowrap;
            }

            input[type='text'] {
                font: inherit;
                padding: 0.15em 0.3em;
            }

            .coordinate {
                width: 4.5em;
            }

            .name {
                width: 10em;
            }

            .small {
                width: 2.5em;
            }

            .problem {
                color: #a00;
                margin: 0.3em 0;
            }

            .hint {
                color: #555;
                font-size: 0.9em;
            }

            table {
                margin: 0.6em 0;
            }

            /* The tables are wider than a phone, and the page hides
               horizontal overflow, so they scroll inside a box of their own
               rather than being cut off. */
            .scroll,
            .diagram-holder {
                max-width: 100%;
                overflow-x: auto;
            }

            tr.chosen td {
                font-weight: bold;
            }

            tr.winner td {
                background-color: #d6f0d6;
            }

            .status {
                white-space: nowrap;
            }

            .paired {
                color: #1a7a1a;
            }

            .one-way,
            .split {
                color: #b35900;
            }

            .none {
                color: #a00;
            }

            .status.ignored {
                color: #777;
            }

            .verdict {
                font-weight: bold;
            }

            .good::before {
                content: '✔ ';
                color: #1a7a1a;
            }

            .bad::before {
                content: '✘ ';
                color: #a00;
            }

            .legend {
                list-style: none;
                padding: 0;
            }

            .swatch {
                border: 1px solid #555;
                display: inline-block;
                height: 0.9em;
                margin-right: 0.4em;
                vertical-align: middle;
                width: 1.4em;
            }

            .ideal {
                background-color: #ddf;
                padding: 0.3em 0.6em;
            }

            .ideal code {
                background-color: transparent;
                font-weight: bold;
            }
        `,
        template: html`
            <div *for="group of groups">
                <h2>{{group.label}} portals</h2>
                <p class="hint" *if="!group.rows.length">None yet.</p>
                <div
                    class="portal-row"
                    data-id="{{row.id}}"
                    #class="{
                        chosen: row.id === selectedId,
                        ignored: row.ignored,
                    }"
                    *for="row of group.rows track row.id"
                >
                    <div class="fields">
                        <label>
                            Name
                            <input
                                type="text"
                                class="name"
                                autocomplete="off"
                                .value="row.name"
                                @input="setField(row.id, 'name', $event)"
                            />
                        </label>
                        <fieldset>
                            <legend>Obsidian under one end</legend>
                            <label>
                                X
                                <input
                                    type="text"
                                    class="coordinate"
                                    autocomplete="off"
                                    .value="row.fx"
                                    @input="setField(row.id, 'fx', $event)"
                                    @paste="paste(row.id, 'f', $event)"
                                />
                            </label>
                            <label>
                                Y
                                <input
                                    type="text"
                                    class="coordinate"
                                    autocomplete="off"
                                    .value="row.fy"
                                    @input="setField(row.id, 'fy', $event)"
                                    @paste="paste(row.id, 'f', $event)"
                                />
                            </label>
                            <label>
                                Z
                                <input
                                    type="text"
                                    class="coordinate"
                                    autocomplete="off"
                                    .value="row.fz"
                                    @input="setField(row.id, 'fz', $event)"
                                    @paste="paste(row.id, 'f', $event)"
                                />
                            </label>
                        </fieldset>
                        <fieldset>
                            <legend>Obsidian under the other end</legend>
                            <label>
                                X
                                <input
                                    type="text"
                                    class="coordinate"
                                    autocomplete="off"
                                    .value="row.lx"
                                    @input="setField(row.id, 'lx', $event)"
                                    @paste="paste(row.id, 'l', $event)"
                                />
                            </label>
                            <label>
                                Y
                                <input
                                    type="text"
                                    class="coordinate"
                                    autocomplete="off"
                                    .value="row.ly"
                                    @input="setField(row.id, 'ly', $event)"
                                    @paste="paste(row.id, 'l', $event)"
                                />
                            </label>
                            <label>
                                Z
                                <input
                                    type="text"
                                    class="coordinate"
                                    autocomplete="off"
                                    .value="row.lz"
                                    @input="setField(row.id, 'lz', $event)"
                                    @paste="paste(row.id, 'l', $event)"
                                />
                            </label>
                        </fieldset>
                        <label>
                            Opening height
                            <input
                                type="text"
                                class="small"
                                autocomplete="off"
                                .value="row.height"
                                @input="setField(row.id, 'height', $event)"
                            />
                        </label>
                        <span>
                            <button type="button" @click="select(row.id)">
                                Details
                            </button>
                            <button type="button" @click="remove(row.id)">
                                Remove
                            </button>
                        </span>
                        <span class="left-out" *if="row.ignored">
                            Left out
                        </span>
                    </div>
                    <p class="problem" *for="problem of row.problems">
                        {{problem}}
                    </p>
                    <details class="adjust">
                        <summary>Move or leave out</summary>
                        <div class="adjust-body">
                            <div class="include">
                                <label>
                                    <input
                                        type="checkbox"
                                        .checked="!row.ignored"
                                        @change="setIncluded(row.id, $event)"
                                    />
                                    Include in the search
                                </label>
                                <p class="hint">
                                    Untick it to see how the other portals link
                                    without this one, as if it were broken.
                                </p>
                            </div>
                            <div class="mover">
                                <div
                                    class="compass"
                                    role="group"
                                    aria-label="Move one block"
                                >
                                    <button
                                        type="button"
                                        class="north"
                                        title="North: Z goes down by 1"
                                        aria-label="Move north, Z minus 1"
                                        .disabled="!row.moves.north"
                                        @click="move(row.id, 'north')"
                                    >
                                        N<small>&minus;Z</small>
                                    </button>
                                    <button
                                        type="button"
                                        class="west"
                                        title="West: X goes down by 1"
                                        aria-label="Move west, X minus 1"
                                        .disabled="!row.moves.west"
                                        @click="move(row.id, 'west')"
                                    >
                                        W<small>&minus;X</small>
                                    </button>
                                    <span class="rose"></span>
                                    <button
                                        type="button"
                                        class="east"
                                        title="East: X goes up by 1"
                                        aria-label="Move east, X plus 1"
                                        .disabled="!row.moves.east"
                                        @click="move(row.id, 'east')"
                                    >
                                        E<small>+X</small>
                                    </button>
                                    <button
                                        type="button"
                                        class="south"
                                        title="South: Z goes up by 1"
                                        aria-label="Move south, Z plus 1"
                                        .disabled="!row.moves.south"
                                        @click="move(row.id, 'south')"
                                    >
                                        S<small>+Z</small>
                                    </button>
                                </div>
                                <div
                                    class="height"
                                    role="group"
                                    aria-label="Move up or down"
                                >
                                    <button
                                        type="button"
                                        title="Up: Y goes up by 1"
                                        aria-label="Move up, Y plus 1"
                                        .disabled="!row.moves.up"
                                        @click="move(row.id, 'up')"
                                    >
                                        +<small>up</small>
                                    </button>
                                    <span class="axis">Y</span>
                                    <button
                                        type="button"
                                        title="Down: Y goes down by 1"
                                        aria-label="Move down, Y minus 1"
                                        .disabled="!row.moves.down"
                                        @click="move(row.id, 'down')"
                                    >
                                        &minus;<small>down</small>
                                    </button>
                                </div>
                            </div>
                            <p class="hint" *if="!row.moves.north">
                                Fill in both ends to move it.
                            </p>
                            <div class="copy">
                                <button type="button" @click="copy(row.id)">
                                    Copy this portal
                                </button>
                                <p class="hint">
                                    The copy goes right below, left out to start
                                    with, so you can move it and try it without
                                    losing this one.
                                </p>
                            </div>
                        </div>
                    </details>
                </div>
                <p>
                    <button type="button" @click="add(group.dimension)">
                        {{group.addLabel}}
                    </button>
                </p>
            </div>

            <p>
                <button type="button" @click="loadExample()">
                    Load the example
                </button>
                <button type="button" @click="removeAll()">
                    Remove every portal
                </button>
            </p>

            <div *if="overview.length">
                <h2>Where each portal leads</h2>
                <div class="scroll">
                    <table>
                        <thead>
                            <tr>
                                <th>Portal</th>
                                <th>Leads to</th>
                                <th>The way back</th>
                                <th>Status</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr
                                *for="line of overview track line.id"
                                #class="{ chosen: line.id === selectedId }"
                            >
                                <td>{{line.label}}</td>
                                <td>{{line.goesTo}}</td>
                                <td>{{line.back}}</td>
                                <td class="status {{line.status}}">
                                    {{line.statusText}}
                                </td>
                                <td>
                                    <button
                                        type="button"
                                        @click="select(line.id)"
                                    >
                                        Details
                                    </button>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <div *if="leftOut">
                <h2>{{leftOut}}</h2>
                <p>
                    {{leftOut}} is left out, so every search acts as if it were
                    not there: nothing links to it, and nothing here works out
                    where it leads. Open "Move or leave out" on it and tick
                    "Include in the search" to bring it back.
                </p>
            </div>

            <div *if="detail">
                <h2>{{detail.title}}</h2>

                <h3>Where the game looks</h3>
                <p>{{detail.feet}}</p>
                <ul>
                    <li *for="line of detail.math">{{line}}</li>
                </ul>
                <p>{{detail.search}}</p>

                <h3>Where its partner should go</h3>
                <p class="ideal">{{detail.ideal}}</p>
                <p *for="note of detail.idealNotes">{{note}}</p>

                <h3>{{detail.to}} portals, ranked</h3>
                <p *if="!detail.ranking.length">
                    No {{detail.to}} portals are entered yet.
                </p>
                <div class="scroll" *if="detail.ranking.length">
                    <table>
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>Portal</th>
                                <th>Nearest portal block</th>
                                <th>Distance</th>
                                <th>In the search area</th>
                                <th>Result</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr
                                *for="item of detail.ranking"
                                #class="{ winner: item.winner }"
                            >
                                <td>{{item.rank}}</td>
                                <td>{{item.name}}</td>
                                <td>{{item.nearest}}</td>
                                <td>{{item.distance}}</td>
                                <td>{{item.inRange}}</td>
                                <td>{{item.result}}</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <p class="verdict {{detail.verdictClass}}">
                    {{detail.verdict}}
                </p>
                <p *for="note of detail.notes">{{note}}</p>

                <div *if="detail.diagram">
                    <h3>Where you stand decides</h3>
                    <p>
                        Seen from above, with the portal's length running
                        {{detail.diagram.alongLabel}} and
                        {{detail.diagram.acrossLabel}}. The purple dashes are
                        the portal blocks and the dark squares are the frame.
                        Each coloured patch is where your feet can be, and the
                        colour is where that takes you. Point at a patch for the
                        exact numbers; F3 shows your feet as
                        <code>XYZ</code>.
                    </p>
                    <div
                        class="diagram-holder"
                        .inner-h-t-m-l="detail.diagram.svg"
                    ></div>
                    <ul class="legend">
                        <li *for="item of detail.legend">
                            <span
                                class="swatch"
                                style="background-color: {{item.color}}"
                            ></span>
                            {{item.label}}
                        </li>
                    </ul>
                    <details>
                        <summary>Every standing spot, in numbers</summary>
                        <div class="scroll">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Your feet</th>
                                        <th>Search starts at</th>
                                        <th>Leads to</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr *for="spot of detail.spots">
                                        <td>{{spot.feet}}</td>
                                        <td>{{spot.target}}</td>
                                        <td>{{spot.result}}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </details>
                </div>

                <h3>The way back</h3>
                <ul *if="detail.returns.length">
                    <li
                        *for="line of detail.returns"
                        class="{{line.good ? 'good' : 'bad'}}"
                    >
                        {{line.text}}
                    </li>
                </ul>
                <p *if="!detail.returns.length">
                    There is nothing to come back through until its partner
                    exists.
                </p>

                <h3>Find a spot for its partner</h3>
                <portal-placement-map
                    .source="selectedPortal"
                    .portals="portals"
                    @use-placement="usePlacement($event.detail)"
                ></portal-placement-map>
            </div>
        `,
    },
    class {
        rows: Row[] = [];
        groups: Group[] = [];
        portals: Portal[] = [];
        overview: OverviewLine[] = [];
        selectedId = '';
        selectedPortal: Portal | null = null;
        detail: Detail | null = null;
        /** The label of the chosen portal while it is left out. */
        leftOut = '';

        private counter = 0;
        private host: HTMLElement;

        constructor(metadata: ControllerMetadata) {
            this.host = metadata.host;
        }

        onInit() {
            this.load();
            this.refresh();
        }

        private load() {
            try {
                const saved = JSON.parse(
                    localStorage.getItem(STORAGE_KEY) ?? 'null',
                );

                if (saved && Array.isArray(saved.rows)) {
                    this.rows = saved.rows;
                    this.selectedId = String(saved.selectedId ?? '');
                }
            } catch {
                // Nothing saved, or storage is off; start empty.
            }

            if (!this.rows.length) {
                this.rows = [this.blank('overworld'), this.blank('nether')];
            }

            this.counter = this.rows.reduce(
                (n, row) => Math.max(n, Number(row.id.slice(1)) || 0),
                0,
            );
        }

        private save() {
            try {
                localStorage.setItem(
                    STORAGE_KEY,
                    JSON.stringify({
                        rows: this.rows,
                        selectedId: this.selectedId,
                    }),
                );
            } catch {
                // Private browsing or storage full: it still works, it just
                // will not remember.
            }
        }

        private nextId() {
            this.counter += 1;

            return `p${this.counter}`;
        }

        private blank(dimension: Dimension, name = ''): Row {
            const count =
                this.rows.filter((r) => r.dimension === dimension).length + 1;

            return {
                id: this.nextId(),
                name: name || `${DIMENSIONS[dimension].label} ${count}`,
                dimension,
                fx: '',
                fy: '',
                fz: '',
                lx: '',
                ly: '',
                lz: '',
                height: '3',
                ignored: false,
            };
        }

        add(dimension: Dimension) {
            this.rows = [...this.rows, this.blank(dimension)];
            this.refresh();
        }

        remove(id: string) {
            this.rows = this.rows.filter((r) => r.id !== id);
            this.refresh();
        }

        removeAll() {
            if (!confirm('Remove every portal from this page?')) {
                return;
            }

            this.rows = [];
            this.rows = [this.blank('overworld'), this.blank('nether')];
            this.selectedId = '';
            this.refresh();
        }

        loadExample() {
            this.rows = [];
            this.rows = EXAMPLE.map(([name, dimension, first, last]) => ({
                ...this.blank(dimension, name),
                fx: String(first[0]),
                fy: String(first[1]),
                fz: String(first[2]),
                lx: String(last[0]),
                ly: String(last[1]),
                lz: String(last[2]),
            }));
            this.selectedId = this.rows[2].id;
            this.refresh();
        }

        setField(id: string, field: Field, event: Event) {
            const value = (event.target as HTMLInputElement).value;

            this.rows = this.rows.map((r) =>
                r.id === id ? { ...r, [field]: value } : r,
            );
            this.refresh();
        }

        /** Pasting "Targeted Block: 1, 2, 3" fills in all three. */
        paste(id: string, end: 'f' | 'l', event: ClipboardEvent) {
            const numbers = coordinatesIn(
                event.clipboardData?.getData('text') ?? '',
            );

            if (numbers.length !== 3 && numbers.length !== 6) {
                return;
            }

            event.preventDefault();
            const text = numbers.map(String);
            const update: Partial<Row> =
                numbers.length === 6
                    ? {
                          fx: text[0],
                          fy: text[1],
                          fz: text[2],
                          lx: text[3],
                          ly: text[4],
                          lz: text[5],
                      }
                    : {
                          [`${end}x`]: text[0],
                          [`${end}y`]: text[1],
                          [`${end}z`]: text[2],
                      };

            this.rows = this.rows.map((r) =>
                r.id === id ? { ...r, ...update } : r,
            );
            this.refresh();
        }

        select(id: string) {
            this.selectedId = id;
            this.refresh();
        }

        setIncluded(id: string, event: Event) {
            const ignored = !(event.target as HTMLInputElement).checked;

            this.rows = this.rows.map((r) =>
                r.id === id ? { ...r, ignored } : r,
            );
            this.refresh();
        }

        /**
         * A copy right below the original, for trying it somewhere else.
         * It starts left out: two portals cannot share the same blocks, and
         * an included copy would tie with its original in every search.
         */
        copy(id: string) {
            const index = this.rows.findIndex((r) => r.id === id);

            if (index < 0) {
                return;
            }

            const original = this.rows[index];
            const copy: Row = {
                ...original,
                id: this.nextId(),
                name: copyName(
                    original.name,
                    this.rows
                        .filter((r) => r.dimension === original.dimension)
                        .map((r) => r.name),
                ),
                ignored: true,
            };

            this.rows = [
                ...this.rows.slice(0, index + 1),
                copy,
                ...this.rows.slice(index + 1),
            ];
            this.refresh();

            // Moving it is the point, so open its controls. Fudgel draws the
            // new row in a microtask, which a timeout waits out.
            setTimeout(() => {
                const added = this.host.querySelector<HTMLElement>(
                    `.portal-row[data-id="${copy.id}"]`,
                );
                const details =
                    added?.querySelector<HTMLDetailsElement>('details.adjust');

                if (added && details) {
                    details.open = true;
                    added.scrollIntoView({ block: 'nearest' });
                }
            });
        }

        /** One block over; both ends move, so the shape stays the same. */
        move(id: string, direction: Direction) {
            const row = this.rows.find((r) => r.id === id);
            const ends = row && moveEnds(toSpec(row), direction);

            if (!ends) {
                return;
            }

            this.rows = this.rows.map((r) =>
                r === row
                    ? {
                          ...r,
                          fx: String(ends.first.x),
                          fy: String(ends.first.y),
                          fz: String(ends.first.z),
                          lx: String(ends.last.x),
                          ly: String(ends.last.y),
                          lz: String(ends.last.z),
                      }
                    : r,
            );
            this.refresh();
        }

        usePlacement(detail: {
            replacingId: string | null;
            placement: Placement;
        }) {
            const { placement } = detail;
            const coordinates = {
                fx: String(placement.first.x),
                fy: String(placement.first.y),
                fz: String(placement.first.z),
                lx: String(placement.last.x),
                ly: String(placement.last.y),
                lz: String(placement.last.z),
                height: String(placement.height),
            };
            const existing = this.rows.find((r) => r.id === detail.replacingId);

            if (existing) {
                this.rows = this.rows.map((r) =>
                    r === existing ? { ...r, ...coordinates } : r,
                );
            } else {
                const source = this.selectedPortal;
                const row = this.blank(
                    placement.dimension,
                    source ? source.name : '',
                );

                this.rows = [...this.rows, { ...row, ...coordinates }];
            }

            this.refresh();
        }

        private refresh() {
            const read = this.rows.map((row) => ({
                row,
                ...readPortal(toSpec(row)),
            }));

            this.groups = (['overworld', 'nether'] as Dimension[]).map(
                (dimension) => ({
                    dimension,
                    label: DIMENSIONS[dimension].label,
                    addLabel:
                        dimension === 'overworld'
                            ? 'Add an Overworld portal'
                            : 'Add a Nether portal',
                    rows: read
                        .filter((r) => r.row.dimension === dimension)
                        .map((r) => ({
                            ...r.row,
                            problems: r.problems,
                            moves: Object.fromEntries(
                                MOVES.map((direction) => [
                                    direction,
                                    moveEnds(toSpec(r.row), direction) !== null,
                                ]),
                            ) as Record<Direction, boolean>,
                        })),
                }),
            );

            // Keep the same Portal objects while nothing about them changes,
            // so the placement map only redraws when it has to.
            // A portal left out is not searched for, and does not search.
            const previous = new Map(this.portals.map((p) => [p.id, p]));
            this.portals = read
                .filter((r) => r.portal && !r.row.ignored)
                .map((r) => {
                    const portal = r.portal as Portal;
                    const old = previous.get(portal.id);

                    return old && JSON.stringify(old) === JSON.stringify(portal)
                        ? old
                        : portal;
                });

            const summaries = new Map(
                summarize(this.portals).map((s) => [s.portal.id, s]),
            );

            // Left-out portals stay in the overview, in the order entered,
            // so the list still accounts for every portal.
            this.overview = read.flatMap(({ row, portal }) => {
                const summary = summaries.get(row.id);

                if (summary) {
                    return [this.overviewLine(summary)];
                }

                return portal
                    ? [
                          {
                              id: portal.id,
                              label: portalLabel(portal),
                              goesTo: '-',
                              back: '-',
                              status: 'ignored',
                              statusText: 'Left out',
                          },
                      ]
                    : [];
            });
            const chosen = summaries.get(this.selectedId);
            const chosenRead = read.find((r) => r.row.id === this.selectedId);
            this.selectedPortal = chosen ? chosen.portal : null;
            this.detail = chosen ? this.describe(chosen) : null;
            this.leftOut =
                !chosen && chosenRead?.portal && chosenRead.row.ignored
                    ? portalLabel(chosenRead.portal)
                    : '';
            this.save();
        }

        private overviewLine(summary: Summary): OverviewLine {
            const { portal, report, returns, status } = summary;
            const goesTo = report.winners.map((p) => p.name);

            if (report.createsNew !== 'none') {
                goesTo.push('a new portal');
            }

            const back = returns.map((r) => {
                const prefix = returns.length > 1 ? `${r.portal.name}: ` : '';

                if (r.back === 'all') {
                    return `${prefix}back here`;
                }

                if (r.back === 'none') {
                    return `${prefix}to ${labels(r.elsewhere)} instead`;
                }

                return `${prefix}back here or to ${labels(r.elsewhere)}`;
            });
            const statusText = {
                paired: 'Linked both ways',
                'one-way': 'One way only',
                split: 'Depends where you stand',
                none: 'Nothing in reach',
            }[status];
            const sameName = this.portals.find(
                (p) =>
                    p.dimension === report.to &&
                    p.name.trim().toLowerCase() ===
                        portal.name.trim().toLowerCase(),
            );
            const misnamed =
                status === 'paired' &&
                sameName &&
                report.winners[0] !== sameName
                    ? `, but not with the ${DIMENSIONS[report.to].label} ${sameName.name}`
                    : '';

            return {
                id: portal.id,
                label: portalLabel(portal),
                goesTo:
                    goesTo.join(goesTo.length > 1 ? ' or ' : '') +
                    (report.tie ? ' (with a tie)' : ''),
                back: back.join('; ') || '-',
                status: misnamed ? 'one-way' : status,
                statusText: statusText + misnamed,
            };
        }

        private describe(summary: Summary): Detail {
            const { portal, report, returns } = summary;
            const from = DIMENSIONS[portal.dimension].label;
            const to = DIMENSIONS[report.to].label;
            const { area } = report;
            const scale = describeScale(report.scale);
            const values = (steps: { value: number }[]) =>
                listValues(steps.map((s) => s.value));
            const scaled = (n: number) => formatFeet(n * report.scale);

            const math = [
                `X: ${formatFeet(area.x.from)} to ${formatFeet(area.x.to)} ${scale} = ${scaled(area.x.from)} to ${scaled(area.x.to)}, rounded down to ${values(report.xSteps)}.`,
                `Z: ${formatFeet(area.z.from)} to ${formatFeet(area.z.to)} ${scale} = ${scaled(area.z.from)} to ${scaled(area.z.to)}, rounded down to ${values(report.zSteps)}.`,
                `Y stays ${area.y}.`,
            ];

            const r = report.radius;
            const xs = report.xSteps.map((s) => s.value);
            const zs = report.zSteps.map((s) => s.value);
            const one = report.routes.length === 1;
            const search = `So the game looks for ${to} portal blocks with X from ${xs[0] - r} to ${(xs.at(-1) as number) + r} and Z from ${zs[0] - r} to ${(zs.at(-1) as number) + r}, at any height${one ? '' : ', depending on the spot'}, and takes the one closest to ${one ? formatBlock(report.routes[0].target) : 'that spot'}. The search reaches ${r} blocks in X and Z, in a square.`;

            const ideal = idealPartner(portal);
            const idealNotes: string[] = [];

            if (ideal.first.y !== ideal.wantedY) {
                idealNotes.push(
                    `This portal's floor is at Y ${ideal.wantedY}, which the ${to} does not have, so that is as close as it gets. The height difference counts against it in every search.`,
                );
            }

            if (report.to === 'nether') {
                const top = ideal.first.y + ideal.height + 1;

                if (ideal.first.y <= 4) {
                    idealNotes.push(
                        'The bottom of the Nether is bedrock up to Y 4, so that spot may need to be dug out of the floor or raised a little.',
                    );
                } else if (top >= 123 && ideal.first.y <= 127) {
                    idealNotes.push(
                        'That runs into the bedrock ceiling, which is between Y 123 and 127. Go a little lower, or build on the roof above Y 127.',
                    );
                }
            }

            const middleTarget = report.middle;
            const ranking = report.ranking.map((item, index) => {
                let inRange = 'Yes';
                let result = 'A closer portal wins';

                if (item.inRange === 'some') {
                    inRange = 'From part of the portal';
                } else if (item.inRange === 'none') {
                    inRange = `No, ${item.outsideBy} ${item.outsideBy === 1 ? 'block' : 'blocks'} out`;
                    result = 'Never considered';
                }

                if (item.wins === 'all') {
                    result = 'Chosen';
                } else if (item.wins === 'some') {
                    result = 'Chosen from part of the portal';
                }

                const distance =
                    formatDistance(item.closest) +
                    (item.farthest - item.closest > 0.005
                        ? ` to ${formatDistance(item.farthest)}`
                        : '');

                return {
                    rank: item.inRange === 'none' ? '-' : String(index + 1),
                    name: item.portal.name,
                    nearest: formatBlock(item.nearest),
                    distance,
                    inRange,
                    result,
                    winner: item.wins !== 'none',
                };
            });

            let verdict: string;
            let verdictClass = 'bad';
            const winners = report.winners;

            if (report.createsNew === 'all') {
                verdict = `Nothing is in reach, so going through builds a new ${to} portal.`;
            } else if (
                winners.length === 1 &&
                report.createsNew === 'none' &&
                !report.tie
            ) {
                verdict = `From anywhere in this portal you arrive at ${winners[0].name}.`;
                verdictClass = 'good';
            } else {
                const parts = winners.map(
                    (w) =>
                        `${w.name} from ${percent(
                            areaShare(
                                report,
                                report.routes.filter(
                                    (route) => sureWinner(route.best) === w,
                                ),
                            ),
                        )} of it`,
                );

                if (report.createsNew === 'some') {
                    parts.push(
                        `a new portal from ${percent(
                            areaShare(
                                report,
                                report.routes.filter(
                                    (route) => !route.best.entry,
                                ),
                            ),
                        )}`,
                    );
                }

                if (report.tie) {
                    parts.push(
                        `a coin toss from ${percent(
                            areaShare(
                                report,
                                report.routes.filter(
                                    (route) => route.best.tied.length,
                                ),
                            ),
                        )}, where two portals are exactly as close at the same height`,
                    );
                }

                verdict = `Where you arrive depends on where you stand: ${parts.join(', ')}.`;
            }

            const notes = this.notes(report, middleTarget);
            const returnLines = this.returnLines(returns);
            const split =
                new Set(report.routes.map((route) => this.key(route))).size > 1;
            const colors = new Map(
                winners.map((w, i) => [w, COLORS[i % COLORS.length]]),
            );
            const legend = winners.map((w) => ({
                color: colors.get(w) as string,
                label: w.name,
            }));

            if (report.createsNew !== 'none') {
                legend.push({ color: NEW_COLOR, label: 'A new portal' });
            }

            if (report.tie) {
                legend.push({ color: TIE_COLOR, label: 'A tie' });
            }

            const axisName = (axis: string) => axis.toUpperCase();
            const spots = report.routes.map((route) => ({
                feet: `${formatStep('X', route.x)}, ${formatStep('Z', route.z)}`,
                target: formatBlock(route.target),
                result: routeResult(route),
            }));

            return {
                title: `${portalLabel(portal)}`,
                from,
                to,
                feet: `Standing in this portal, your feet are somewhere between X ${formatFeet(area.x.from)} and ${formatFeet(area.x.to)}, Z ${formatFeet(area.z.from)} and ${formatFeet(area.z.to)}, at Y ${area.y}. Your hitbox stops at the frame along the opening, but across it you can stand with most of your feet outside the portal block. The game takes wherever you are at the moment it sends you, ${scale.replace('÷', 'divides by').replace('×', 'multiplies by')} for the ${to}, and rounds down:`,
                math,
                search,
                ideal: `Put the obsidian under the ${to} partner at ${formatBlock(ideal.first)} and ${formatBlock(ideal.last)}, with a ${ideal.height}-block opening, running along ${axisName(ideal.axis)} like this one.`,
                idealNotes,
                ranking,
                verdict,
                verdictClass,
                notes,
                returns: returnLines,
                split,
                diagram: split ? this.diagram(report, colors) : null,
                legend,
                spots: split ? spots : [],
            };
        }

        /** What tells two routes apart for the diagram. */
        private key(route: Route) {
            const best = route.best;

            if (!best.entry) {
                return 'new';
            }

            return best.tied.length ? 'tie' : best.entry.portal.id;
        }

        private notes(
            report: LinkReport,
            middle: { x: number; y: number; z: number },
        ) {
            const notes: string[] = [];
            const winner = report.winners[0];

            if (winner) {
                const won = entry(winner, middle, report.radius);
                const flat = (e: ReturnType<typeof entry>) =>
                    Math.hypot(e.block.x - middle.x, e.block.z - middle.z);

                for (const item of report.ranking) {
                    if (item.portal === winner || item.inRange === 'none') {
                        continue;
                    }

                    const other = entry(item.portal, middle, report.radius);

                    if (
                        other.inRange &&
                        flat(other) < flat(won) &&
                        other.distanceSquared > won.distanceSquared
                    ) {
                        const dy = other.block.y - middle.y;

                        notes.push(
                            `${item.portal.name} is closer along the ground (${formatDistance(flat(other))} against ${formatDistance(flat(won))}), but its nearest portal block is ${Math.abs(dy)} ${Math.abs(dy) === 1 ? 'block' : 'blocks'} ${dy > 0 ? 'higher' : 'lower'}, and the game measures straight through, so ${winner.name} wins.`,
                        );
                    }
                }
            }

            if (report.createsNew !== 'none') {
                const target = report.routes.find((r) => !r.best.entry)?.target;
                const y = target
                    ? Math.min(
                          Math.max(target.y, 70),
                          report.to === 'nether' ? 118 : 310,
                      )
                    : 70;

                notes.push(
                    `When nothing is in reach the game builds a portal facing the same way as this one, at the nearest spot with room within 16 blocks of ${target ? formatBlock(target) : 'the search spot'} in X and Z, at any height. If there is no room anywhere it clears a space and puts an obsidian platform at Y ${y}. A built portal can land far enough off that the way back finds a different portal - that is how most one-way links start - so it is better to build the partner yourself.`,
                );
            }

            return notes;
        }

        private returnLines(returns: Summary['returns']) {
            return returns.map((r) => {
                if (r.back === 'all') {
                    return {
                        text: `${portalLabel(r.portal)} brings you back here from anywhere in it.`,
                        good: true,
                    };
                }

                if (r.back === 'none') {
                    return {
                        text: `${portalLabel(r.portal)} never brings you back here; it leads to ${labels(r.elsewhere)}. Pick it above to see why.`,
                        good: false,
                    };
                }

                return {
                    text: `${portalLabel(r.portal)} brings you back here from only part of it; from the rest it leads to ${labels(r.elsewhere)}. Pick it above to see which spots.`,
                    good: false,
                };
            });
        }

        private diagram(report: LinkReport, colors: Map<Portal, string>) {
            const d = routeDiagram(report);
            const s = (n: number) => Math.round(n * SCALE * 1000) / 1000;
            const margin = { left: 70, top: 34, right: 40, bottom: 12 };
            const box = (b: {
                x: number;
                y: number;
                width: number;
                height: number;
            }) => ({
                x: s(b.x) + margin.left,
                y: s(b.y) + margin.top,
                width: s(b.width),
                height: s(b.height),
            });
            const lines: { x1: number; y1: number; x2: number; y2: number }[] =
                [];
            const labels: {
                x: number;
                y: number;
                text: string;
                anchor: string;
            }[] = [];
            const along = d.along.toUpperCase();
            const across = d.across.toUpperCase();
            const every = Math.max(1, Math.ceil(d.width / 12));

            for (let i = 0; i <= d.width; i += 1) {
                const x = s(i) + margin.left;

                lines.push({
                    x1: x,
                    y1: margin.top,
                    x2: x,
                    y2: s(d.height) + margin.top,
                });

                if (i % every === 0 || i === d.width) {
                    labels.push({
                        x,
                        y: margin.top - 10,
                        text: `${along} ${d.left + i}`,
                        anchor: 'middle',
                    });
                }
            }

            for (let j = 0; j <= d.height; j += 1) {
                const y = s(j) + margin.top;

                lines.push({
                    x1: margin.left,
                    y1: y,
                    x2: s(d.width) + margin.left,
                    y2: y,
                });
                labels.push({
                    x: margin.left - 6,
                    y: y + 4,
                    text: `${across} ${d.top + j}`,
                    anchor: 'end',
                });
            }

            const width = s(d.width) + margin.left + margin.right;
            const height = s(d.height) + margin.top + margin.bottom;
            const rect = (
                b: { x: number; y: number; width: number; height: number },
                attributes: string,
                title = '',
            ) =>
                `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" ${attributes}>${title ? `<title>${escape(title)}</title>` : ''}</rect>`;
            const parts: string[] = [];

            // Drawn as markup rather than through the template: the browser
            // parses a template's SVG before anything is bound, and complains
            // about every "{{x}}" that is not yet a length. The template sets
            // it with .inner-h-t-m-l because HTML lowercases attribute names
            // and Fudgel turns dashes into capitals.
            for (const cell of d.cells) {
                const route = cell.route;
                const key = this.key(route);
                const fill =
                    key === 'new'
                        ? NEW_COLOR
                        : key === 'tie'
                          ? TIE_COLOR
                          : (colors.get(
                                route.best.entry?.portal as Portal,
                            ) as string);

                parts.push(
                    rect(
                        box(cell),
                        `fill="${fill}"`,
                        `Feet at ${formatStep('X', route.x)} and ${formatStep('Z', route.z)}: the search starts at ${formatBlock(route.target)} and finds ${routeResult(route)}.`,
                    ),
                );
            }

            for (const line of lines) {
                parts.push(
                    `<line x1="${line.x1}" y1="${line.y1}" x2="${line.x2}" y2="${line.y2}" stroke="#aaa" stroke-width="1"></line>`,
                );
            }

            for (const block of d.obsidian) {
                parts.push(
                    rect(box(block), 'fill="#2b1a3d"', 'Obsidian frame'),
                );
            }

            parts.push(
                rect(
                    box(d.portal),
                    'fill="none" stroke="#7b2fbe" stroke-width="3" stroke-dasharray="6 4"',
                ),
            );

            for (const label of labels) {
                parts.push(
                    `<text x="${label.x}" y="${label.y}" text-anchor="${label.anchor}" font-size="12" fill="#333">${escape(label.text)}</text>`,
                );
            }

            return {
                svg: `<svg class="diagram" viewBox="0 0 ${width} ${height}" width="${width}" role="img" aria-label="Which destination each standing spot leads to" style="display: block; max-width: 100%; height: auto; margin: 0.6em 0">${parts.join('')}</svg>`,
                alongLabel: `left to right along ${along}`,
                acrossLabel: `${across} increasing downward`,
            };
        }
    },
);
