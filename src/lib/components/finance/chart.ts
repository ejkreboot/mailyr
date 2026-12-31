// Small helpers shared by the SVG charts.

/** Rounds a maximum up to a clean axis value: 1, 2, 2.5, 5 or 10 times a power of ten. */
export function niceCeil(value: number): number {
	if (value <= 0) return 1;
	const pow = 10 ** Math.floor(Math.log10(value));
	for (const step of [1, 2, 2.5, 5, 10]) if (value <= step * pow) return step * pow;
	return 10 * pow;
}

/** Clean tick values covering [min, max], about `count` of them. */
export function niceTicks(min: number, max: number, count = 3): number[] {
	const span = max - min || Math.abs(max) || 1;
	const step = niceCeil(span / count);
	const out: number[] = [];
	for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
	return out;
}

/** SVG path through the points; a null y breaks the line. */
export function linePath(points: [number, number | null][]): string {
	let d = '';
	let pen = false;
	for (const [x, y] of points) {
		if (y === null) {
			pen = false;
			continue;
		}
		d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
		pen = true;
	}
	return d;
}
