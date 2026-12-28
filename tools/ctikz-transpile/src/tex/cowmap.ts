// A map with cheap copies, for the TeX state that is copied at every branch (thousands of
// macros). A copy freezes the current changes into a shared layer; both maps then write to own,
// new layers. Lookups walk the layers; long chains are flattened.

const DELETED = Symbol("deleted")
type Slot<V> = V | typeof DELETED

interface Layer<K, V> {
	own: Map<K, Slot<V>>
	parent: Layer<K, V> | undefined
	depth: number
}

const MAX_DEPTH = 12
/** someKey: the matching entries of a shared layer, per pattern */
const matchCache = new WeakMap<object, Map<string, [unknown, unknown][]>>()
/** a layer this large is never merged by flatten (it stays shared) */
const LARGE = 1024

export class CowMap<K, V> {
	private top: Layer<K, V>

	constructor(entries?: Iterable<[K, V]>) {
		this.top = { own: new Map(entries ?? []), parent: undefined, depth: 0 }
	}

	get(k: K): V | undefined {
		for (let l: Layer<K, V> | undefined = this.top; l; l = l.parent) {
			const v = l.own.get(k)
			if (v !== undefined) return v === DELETED ? undefined : v
		}
		return undefined
	}
	has(k: K): boolean {
		return this.get(k) !== undefined
	}
	set(k: K, v: V): this {
		this.top.own.set(k, v)
		return this
	}
	delete(k: K): boolean {
		const had = this.has(k)
		if (this.top.parent) this.top.own.set(k, DELETED)
		else this.top.own.delete(k)
		return had
	}

	/** An independent copy (O(1) apart from occasional flattening). */
	clone(): CowMap<K, V> {
		if (this.top.depth >= MAX_DEPTH) this.flatten()
		// the current layer becomes shared and read-only (an empty one is skipped)
		const frozen = this.top.own.size || !this.top.parent ? this.top : this.top.parent
		const layer = (): Layer<K, V> => ({ own: new Map(), parent: frozen, depth: frozen.depth + 1 })
		this.top = layer()
		const c = new CowMap<K, V>()
		c.top = layer()
		return c
	}

	/**
	 * Merge the small layers on top into one, down to the first large layer (or the root). The
	 * large layers stay shared with the other copies: a full copy would cost thousands of entries
	 * every few clones, and changedKeys would then see every key as changed.
	 */
	private flatten(): void {
		const upper: Layer<K, V>[] = []
		let base: Layer<K, V> | undefined = this.top
		while (base && base.parent && base.own.size < LARGE) {
			upper.push(base)
			base = base.parent
		}
		if (upper.length < 2) return
		const own = new Map<K, Slot<V>>()
		for (let i = upper.length - 1; i >= 0; i--) for (const [k, v] of upper[i].own) own.set(k, v)
		this.top = { own, parent: base, depth: base!.depth + 1 }
	}

	*entries(): IterableIterator<[K, V]> {
		const seen = new Set<K>()
		for (let l: Layer<K, V> | undefined = this.top; l; l = l.parent)
			for (const [k, v] of l.own) {
				if (seen.has(k)) continue
				seen.add(k)
				if (v !== DELETED) yield [k, v]
			}
	}
	/**
	 * Whether some key matches `re` (\ifcsname with a symbolic part). The layers below the top are
	 * shared and never change, so their matches are cached per pattern.
	 */
	someKey(re: RegExp): boolean {
		const deleted = new Set<K>()
		for (let l: Layer<K, V> | undefined = this.top; l; l = l.parent) {
			let hits = l === this.top ? undefined : matchCache.get(l)?.get(re.source)
			if (!hits) {
				hits = []
				for (const [k, v] of l.own) if (re.test(String(k))) hits.push([k, v])
				if (l !== this.top) {
					const c = matchCache.get(l) ?? new Map()
					c.set(re.source, hits)
					matchCache.set(l, c)
				}
			}
			for (const [k, v] of hits as [K, Slot<V>][]) {
				if (deleted.has(k)) continue
				if (v !== DELETED) return true
				deleted.add(k)
			}
		}
		return false
	}
	[Symbol.iterator](): IterableIterator<[K, V]> {
		return this.entries()
	}
	*keys(): IterableIterator<K> {
		for (const [k] of this) yield k
	}

	/** Keys whose values may differ between the two maps (those set above their shared layers). */
	changedKeys(other: CowMap<K, V>): Set<K> {
		const chain = (m: CowMap<K, V>) => {
			const s = new Set<Layer<K, V>>()
			for (let l: Layer<K, V> | undefined = m.top; l; l = l.parent) s.add(l)
			return s
		}
		const a = chain(this),
			b = chain(other)
		const keys = new Set<K>()
		for (const [mine, theirs] of [
			[a, b],
			[b, a],
		])
			for (const l of mine) if (!theirs.has(l)) for (const k of l.own.keys()) keys.add(k)
		return keys
	}
}
