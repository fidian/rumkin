/**
 * Where a portal's partner could go, tried at every spot around the ideal
 * one:
 *
 *     <portal-placement-map
 *         .source="portal"
 *         .portals="portals"
 *         @use-placement="usePlacement($event.detail)"
 *     ></portal-placement-map>
 *
 * Each square is the obsidian under the low end of the partner's opening.
 * Its colour says whether a partner built there links both ways from every
 * standing spot, and whether it would change where any other portal goes.
 * Picking a square and pressing the button sends `use-placement` with the
 * placement and the id of the portal being moved, or null for a new one.
 *
 * Drawn on a canvas: a map is up to 65 by 65 squares, and that many SVG
 * elements make every redraw slow. The testing is PlacementTester in
 * nether-portals.ts.
 */
import { component, css, emit, html } from 'fudgel';
import {
    DIMENSIONS,
    MAX_HEIGHT,
    MAX_WIDTH,
    MIN_HEIGHT,
    MIN_WIDTH,
    PlacementTester,
    clampObsidianY,
    formatBlock,
    idealPartner,
    linkReport,
    otherDimension,
    placementAt,
    placementGrid,
    portalLabel,
    type Axis,
    type Coordinates,
    type Fit,
    type Placement,
    type PlacementCheck,
    type PlacementGrid,
    type Portal,
    type Share,
    type Shape,
} from './nether-portals.ts';

/** How far the map reaches from the ideal spot, in blocks. */
const RADIUS = { nether: 16, overworld: 32 };

const FILLS: Record<Fit, string> = {
    good: '#2e9e44',
    disturbs: '#f0b400',
    partial: '#f4a6a0',
    fails: '#ececec',
};

const LEGEND: { fit: Fit; label: string }[] = [
    {
        fit: 'good',
        label: 'Linked both ways from anywhere, nothing else changes',
    },
    {
        fit: 'disturbs',
        label: 'Linked both ways, but another portal would change where it goes',
    },
    { fit: 'partial', label: 'Works from only part of a portal' },
    { fit: 'fails', label: 'Does not link back, or is never reached' },
];

function shareText(share: Share) {
    return { all: 'anywhere in', some: 'only part of', none: 'no part of' }[
        share
    ];
}

component(
    'portal-placement-map',
    {
        prop: ['source', 'portals'],
        style: css`
            :host {
                display: block;
            }

            .controls {
                display: flex;
                flex-wrap: wrap;
                gap: 0.4em 1.2em;
            }

            label {
                white-space: nowrap;
            }

            input[type='text'] {
                font: inherit;
                padding: 0.15em 0.3em;
                width: 3.5em;
            }

            canvas {
                cursor: crosshair;
                display: block;
                margin: 0.6em 0;
                max-width: 100%;
                touch-action: manipulation;
            }

            canvas:focus-visible {
                outline: 2px solid #347dbe;
                outline-offset: 2px;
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

            .outline {
                background: transparent;
                border: 2px dashed #000;
            }

            .current {
                background: transparent;
                border: 3px solid #1f3cff;
            }

            .others {
                background: transparent;
                border: 2px solid #555;
            }

            .hint {
                color: #555;
                font-size: 0.9em;
            }

            .info {
                background-color: #ddf;
                min-height: 2.8em;
                padding: 0.3em 0.6em;
            }
        `,
        template: html`
            <p>
                Each square is a spot for the obsidian under the low end of the
                partner's opening (the end with the smaller {{axisLabel}}), at
                the height you choose. North is up and east is to the right.
                Point at a square to see what a portal there would do; click it,
                or move with the arrow keys and press Enter, to choose it.
            </p>
            <p class="controls">
                <label>
                    Portal to place
                    <select @input="setMoving($event)">
                        <option value="" .selected="!movingId">
                            A new {{toLabel}} portal
                        </option>
                        <option
                            *for="option of movable"
                            .value="option.id"
                            .selected="option.id === movingId"
                        >
                            Move {{option.name}}
                        </option>
                    </select>
                </label>
                <label>
                    Runs along
                    <select @input="setAxis($event)">
                        <option value="x" .selected="axis === 'x'">
                            X (east-west)
                        </option>
                        <option value="z" .selected="axis === 'z'">
                            Z (north-south)
                        </option>
                    </select>
                </label>
                <label>
                    Width
                    <input
                        type="text"
                        autocomplete="off"
                        .value="widthText"
                        @change="setNumber('width', $event)"
                    />
                </label>
                <label>
                    Height
                    <input
                        type="text"
                        autocomplete="off"
                        .value="heightText"
                        @change="setNumber('height', $event)"
                    />
                </label>
                <label>
                    Obsidian Y
                    <input
                        type="text"
                        autocomplete="off"
                        .value="yText"
                        @change="setNumber('y', $event)"
                    />
                </label>
            </p>
            <p class="hint">{{range}}</p>
            <canvas
                #ref="canvas"
                tabindex="0"
                role="img"
                aria-label="Map of where a partner portal would link correctly"
                @pointermove="hover($event)"
                @pointerleave="leave()"
                @click="pick($event)"
                @keydown="key($event)"
            ></canvas>
            <ul class="legend">
                <li *for="item of legend">
                    <span
                        class="swatch"
                        style="background-color: {{item.color}}"
                    ></span>
                    {{item.label}}
                </li>
                <li>
                    <span class="swatch outline"></span>
                    The ideal spot
                </li>
                <li *if="movingId">
                    <span class="swatch current"></span>
                    Where {{movingName}} is now{{currentNote}}
                </li>
                <li *if="othersShown">
                    <span class="swatch others"></span>
                    Other {{toLabel}} portals, at whatever height they are
                </li>
            </ul>
            <p class="info" aria-live="polite">{{info}}</p>
            <p *if="picked">
                <button type="button" @click="use()">{{useLabel}}</button>
            </p>
        `,
    },
    class {
        source: Portal | null = null;
        portals: Portal[] = [];
        canvas?: HTMLCanvasElement;

        movable: Portal[] = [];
        movingId = '';
        movingName = '';
        axis: Axis = 'x';
        axisLabel = 'X';
        width = 2;
        height = 3;
        y = 64;
        widthText = '2';
        heightText = '3';
        yText = '64';
        toLabel = '';
        range = '';
        info = '';
        currentNote = '';
        othersShown = false;
        picked: Placement | null = null;
        useLabel = '';
        legend = LEGEND.map((item) => ({
            color: FILLS[item.fit],
            label: item.label,
        }));

        private sourceId = '';
        private tester: PlacementTester | null = null;
        private grid: PlacementGrid | null = null;
        private ideal: Placement | null = null;
        private hoverCell: { column: number; row: number } | null = null;
        private pickedCell: { column: number; row: number } | null = null;
        private cell = 10;
        private observer?: ResizeObserver;
        private lastSource: Portal | null = null;
        private lastPortals: Portal[] | null = null;

        onViewInit() {
            this.observer = new ResizeObserver(() => this.draw());
            this.canvas &&
                this.observer.observe(this.canvas.parentElement ?? this.canvas);
            this.update();
        }

        onChange() {
            this.update();
        }

        onDestroy() {
            this.observer?.disconnect();
        }

        /** Start again with sensible choices when the source portal changes. */
        private chooseDefaults(source: Portal) {
            const to = otherDimension(source.dimension);
            const others = this.portals.filter((p) => p.dimension === to);
            const sameName = others.find(
                (p) =>
                    p.name.trim().toLowerCase() ===
                    source.name.trim().toLowerCase(),
            );
            const winners = linkReport(source, this.portals).winners;
            const moving =
                sameName ?? (winners.length === 1 ? winners[0] : undefined);

            this.movingId = moving ? moving.id : '';
            this.shapeFrom(moving ?? null, source);
        }

        private shapeFrom(moving: Portal | null, source: Portal) {
            const to = otherDimension(source.dimension);

            if (moving) {
                this.axis = moving.axis;
                this.width = moving.width;
                this.height = moving.height;
                this.y = moving.min.y - 1;
            } else {
                this.axis = source.axis;
                this.width = source.width;
                this.height = source.height;
                this.y = clampObsidianY(to, source.min.y - 1, source.height);
            }
        }

        private update() {
            const source = this.source;

            if (!this.canvas) {
                return;
            }

            if (!source) {
                this.tester = null;
                this.grid = null;
                this.draw();
                return;
            }

            // The page hands over a new list on every keystroke, holding the
            // same portals when nothing that matters has changed.
            const last = this.lastPortals;
            const same =
                last !== null &&
                last.length === this.portals.length &&
                last.every((p, i) => p === this.portals[i]);

            if (source === this.lastSource && same) {
                return;
            }

            this.lastSource = source;
            this.lastPortals = this.portals;

            if (source.id !== this.sourceId) {
                this.sourceId = source.id;
                this.chooseDefaults(source);
            }

            const to = otherDimension(source.dimension);
            this.toLabel = DIMENSIONS[to].label;
            this.movable = this.portals.filter((p) => p.dimension === to);

            if (
                this.movingId &&
                !this.movable.some((p) => p.id === this.movingId)
            ) {
                this.movingId = '';
            }

            this.recompute();
        }

        private moving() {
            return this.movable.find((p) => p.id === this.movingId) ?? null;
        }

        private recompute() {
            const source = this.source;

            if (!source) {
                return;
            }

            const to = otherDimension(source.dimension);
            const shape: Shape = {
                axis: this.axis,
                width: this.width,
                height: this.height,
            };
            const moving = this.moving();
            const radius = RADIUS[to];

            this.movingName = moving ? moving.name : '';
            this.axisLabel = this.axis.toUpperCase();
            this.widthText = String(this.width);
            this.heightText = String(this.height);
            this.yText = String(this.y);
            this.tester = new PlacementTester(source, this.portals, moving);
            this.ideal = idealPartner(source, shape);

            const center = { ...this.ideal.first, y: this.y };
            this.grid = placementGrid(this.tester, shape, center, radius);

            const corner = this.grid.corner;
            const far = corner.x + this.grid.size - 1;
            const south = corner.z + this.grid.size - 1;
            this.range = `The map covers X ${corner.x} to ${far} and Z ${corner.z} to ${south}, with the obsidian at Y ${this.y}.`;

            if (moving) {
                const at = this.cellOf(moving.min);
                const y = moving.min.y - 1;
                this.currentNote =
                    (at ? '' : ', which is off this map') +
                    (y !== this.y ? `, at Y ${y}` : '');
            } else {
                this.currentNote = '';
            }

            this.othersShown = this.movable.some(
                (p) => p !== moving && this.cellOf(p.min),
            );
            this.pickedCell = null;
            this.picked = null;
            this.info = this.summary();
            this.draw();
        }

        private summary() {
            if (!this.grid) {
                return '';
            }

            const good = this.grid.fits.filter((f) => f === 'good').length;

            if (good) {
                return `${good} of these spots link both ways from anywhere without changing any other portal.`;
            }

            const fine = this.grid.fits.filter((f) => f === 'disturbs').length;

            if (fine) {
                return `No spot here works without changing another portal, but ${fine} link both ways. Try another height, or point at an amber square to see which portal it would affect.`;
            }

            return 'No spot on this map links both ways from anywhere. Try another height, a different width, or turning it sideways; or look at which other portal is in the way in the table above.';
        }

        private cellOf(block: Coordinates) {
            if (!this.grid) {
                return null;
            }

            const column = block.x - this.grid.corner.x;
            const row = block.z - this.grid.corner.z;

            return column >= 0 &&
                row >= 0 &&
                column < this.grid.size &&
                row < this.grid.size
                ? { column, row }
                : null;
        }

        private placementFor(cell: { column: number; row: number }) {
            const grid = this.grid as PlacementGrid;

            return placementAt(this.tester?.to ?? 'nether', grid.shape, {
                x: grid.corner.x + cell.column,
                y: grid.corner.y,
                z: grid.corner.z + cell.row,
            });
        }

        setMoving(event: Event) {
            this.movingId = (event.target as HTMLSelectElement).value;

            if (this.source) {
                this.shapeFrom(this.moving(), this.source);
            }

            this.recompute();
        }

        setAxis(event: Event) {
            this.axis = (event.target as HTMLSelectElement).value as Axis;
            this.recompute();
        }

        setNumber(field: 'width' | 'height' | 'y', event: Event) {
            const value = Math.round(
                Number((event.target as HTMLInputElement).value),
            );
            const to = this.tester?.to ?? 'nether';

            if (Number.isFinite(value)) {
                if (field === 'width') {
                    this.width = Math.min(
                        Math.max(value, MIN_WIDTH),
                        MAX_WIDTH,
                    );
                } else if (field === 'height') {
                    this.height = Math.min(
                        Math.max(value, MIN_HEIGHT),
                        MAX_HEIGHT,
                    );
                } else {
                    this.y = clampObsidianY(to, value, this.height);
                }
            }

            this.y = clampObsidianY(to, this.y, this.height);
            this.recompute();
        }

        private cellAt(event: MouseEvent) {
            const canvas = this.canvas;
            const grid = this.grid;

            if (!canvas || !grid) {
                return null;
            }

            const box = canvas.getBoundingClientRect();
            const size = box.width / grid.size;
            const column = Math.floor((event.clientX - box.left) / size);
            const row = Math.floor((event.clientY - box.top) / size);

            return column >= 0 &&
                row >= 0 &&
                column < grid.size &&
                row < grid.size
                ? { column, row }
                : null;
        }

        hover(event: PointerEvent) {
            const cell = this.cellAt(event);

            this.hoverCell = cell;
            this.info = cell
                ? this.describe(cell)
                : this.pickedCell
                  ? this.describe(this.pickedCell)
                  : this.summary();
            this.draw();
        }

        leave() {
            this.hoverCell = null;
            this.info = this.pickedCell
                ? this.describe(this.pickedCell)
                : this.summary();
            this.draw();
        }

        pick(event: MouseEvent) {
            const cell = this.cellAt(event);

            if (cell) {
                this.choose(cell);
            }
        }

        key(event: KeyboardEvent) {
            const grid = this.grid;

            if (!grid) {
                return;
            }

            const moves: Record<string, [number, number]> = {
                ArrowLeft: [-1, 0],
                ArrowRight: [1, 0],
                ArrowUp: [0, -1],
                ArrowDown: [0, 1],
            };

            if (event.key === 'Enter' && this.picked) {
                event.preventDefault();
                this.use();
                return;
            }

            const move = moves[event.key];

            if (!move) {
                return;
            }

            event.preventDefault();
            const middle = Math.floor(grid.size / 2);
            const from = this.pickedCell ?? { column: middle, row: middle };
            const clamp = (n: number) =>
                Math.min(Math.max(n, 0), grid.size - 1);

            this.choose({
                column: clamp(from.column + move[0]),
                row: clamp(from.row + move[1]),
            });
        }

        private choose(cell: { column: number; row: number }) {
            this.pickedCell = cell;
            this.picked = this.placementFor(cell);
            this.useLabel = this.movingId
                ? `Move ${this.movingName} here`
                : `Add a ${this.toLabel} portal here`;
            this.info = this.describe(cell);
            this.draw();
        }

        use() {
            if (!this.picked) {
                return;
            }

            emit(this, 'use-placement', {
                replacingId: this.movingId || null,
                placement: this.picked,
            });
        }

        private describe(cell: { column: number; row: number }) {
            const tester = this.tester;
            const source = this.source;

            if (!tester || !source) {
                return '';
            }

            const placement = this.placementFor(cell);
            const check: PlacementCheck = tester.check(placement);
            const where = `Obsidian at ${formatBlock(placement.first)} to ${formatBlock(placement.last)}`;
            const name = this.movingName
                ? `${this.movingName} (${this.toLabel})`
                : `a new ${this.toLabel} portal`;
            const from = portalLabel(source);
            let text: string;

            if (check.forward === 'all' && check.back === 'all') {
                text = `${from} and ${name} would link both ways from anywhere in either.`;
            } else {
                text = `Going from ${from} reaches ${name} from ${shareText(check.forward)} it; coming back from ${name} reaches ${from} from ${shareText(check.back)} it.`;
            }

            if (check.disturbed.length) {
                text += ` It would also change where ${check.disturbed.map(portalLabel).join(', ')} goes.`;
            }

            return `${where}: ${text}`;
        }

        private draw() {
            const canvas = this.canvas;

            if (!canvas) {
                return;
            }

            const grid = this.grid;

            if (!grid) {
                canvas.width = 0;
                canvas.height = 0;
                return;
            }

            // Fill the width, but no taller than fits on a laptop screen.
            const available = Math.min(
                canvas.parentElement?.clientWidth || canvas.clientWidth || 400,
                520,
            );
            this.cell = Math.max(
                4,
                Math.min(24, Math.floor(available / grid.size)),
            );
            const pixels = this.cell * grid.size;
            const ratio = window.devicePixelRatio || 1;

            canvas.style.width = `${pixels}px`;
            canvas.style.height = `${pixels}px`;
            canvas.width = Math.round(pixels * ratio);
            canvas.height = Math.round(pixels * ratio);

            const context = canvas.getContext('2d');

            if (!context) {
                return;
            }

            const c = this.cell;
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
            context.clearRect(0, 0, pixels, pixels);

            grid.fits.forEach((fit, index) => {
                context.fillStyle = FILLS[fit];
                context.fillRect(
                    (index % grid.size) * c,
                    Math.floor(index / grid.size) * c,
                    c,
                    c,
                );
            });

            if (c >= 6) {
                context.strokeStyle = 'rgba(0, 0, 0, 0.12)';
                context.lineWidth = 1;
                context.beginPath();

                for (let i = 0; i <= grid.size; i += 1) {
                    context.moveTo(i * c + 0.5, 0);
                    context.lineTo(i * c + 0.5, pixels);
                    context.moveTo(0, i * c + 0.5);
                    context.lineTo(pixels, i * c + 0.5);
                }

                context.stroke();
            }

            const footprint = (
                first: Coordinates,
                axis: Axis,
                width: number,
            ) => {
                const at = {
                    column: first.x - grid.corner.x,
                    row: first.z - grid.corner.z,
                };
                const columns = axis === 'x' ? width : 1;
                const rows = axis === 'z' ? width : 1;

                return [
                    at.column * c,
                    at.row * c,
                    columns * c,
                    rows * c,
                ] as const;
            };

            const moving = this.moving();

            context.lineWidth = 2;
            context.strokeStyle = '#555';
            context.setLineDash([]);

            for (const other of this.movable) {
                if (other !== moving) {
                    const [x, y, w, h] = footprint(
                        other.min,
                        other.axis,
                        other.width,
                    );
                    context.strokeRect(x + 1, y + 1, w - 2, h - 2);
                }
            }

            if (moving) {
                const [x, y, w, h] = footprint(
                    moving.min,
                    moving.axis,
                    moving.width,
                );
                context.lineWidth = 3;
                context.strokeStyle = '#1f3cff';
                context.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
            }

            if (this.ideal) {
                const [x, y, w, h] = footprint(
                    this.ideal.first,
                    grid.shape.axis,
                    grid.shape.width,
                );
                context.lineWidth = 2;
                context.strokeStyle = '#000';
                context.setLineDash([4, 3]);
                context.strokeRect(x + 1, y + 1, w - 2, h - 2);
                context.setLineDash([]);
            }

            for (const [cell, color, width] of [
                [this.hoverCell, 'rgba(0, 0, 0, 0.6)', 2],
                [this.pickedCell, '#000', 3],
            ] as const) {
                if (cell) {
                    const first = {
                        x: grid.corner.x + cell.column,
                        y: grid.corner.y,
                        z: grid.corner.z + cell.row,
                    };
                    const [x, y, w, h] = footprint(
                        first,
                        grid.shape.axis,
                        grid.shape.width,
                    );
                    context.lineWidth = width;
                    context.strokeStyle = color;
                    context.strokeRect(x + 1, y + 1, w - 2, h - 2);
                }
            }
        }
    },
);
