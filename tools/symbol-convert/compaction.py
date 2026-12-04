"""
Stores the variants of the DERIVED_OPTIONS (see settings.py) compactly. The app rebuilds them while loading, see
expandDerivedVariants() in mainController.ts. The format is described in README.md.

A variant of a derived option is compared with its base variant, which has the same options without that one:
- The metadata (everything but the symbol ID and the options) has to be equal, else the variant is kept in full.
- The drawing is only left out if it equals the base drawing plus stroke-linecap="round" on some elements.

This has to run on the final svgo output, because svgo can change the paths.
"""

import xml.dom.minidom as dom

from errors import ConverterError
from settings import DERIVED_OPTIONS


def _elements(node, tag=None) -> list[dom.Element]:
	return [c for c in node.childNodes if c.nodeType == c.ELEMENT_NODE and (tag is None or c.tagName == tag)]


def _text(node) -> str:
	return "".join(c.data for c in node.childNodes if c.nodeType == c.TEXT_NODE).strip()


def _canonical(node, skip=()):
	"""
	A comparable form of an element, which ignores the order of attributes and the whitespace between elements.
	"""
	attributes = tuple(sorted((k, v) for k, v in node.attributes.items() if k not in skip))
	return (node.tagName, attributes, _text(node), tuple(_canonical(c) for c in _elements(node)))


def _option_names(variant) -> frozenset[str]:
	return frozenset(o.getAttribute("name") for o in _elements(variant, "option"))


def _metadata(variant):
	"""
	Everything the app reads of a variant, except its symbol ID and its options.
	"""
	children = sorted(_canonical(c) for c in _elements(variant) if c.tagName not in ("option", "derived"))
	return (_canonical(variant, ("for",))[1], tuple(children))


def _round_cap_positions(base, symbol) -> list[int] | None:
	"""
	The positions (in document order below the symbol, starting at 0) of the elements which need
	stroke-linecap="round" to turn the base drawing into the one of symbol. None if anything else differs.
	"""
	base_elements = [base, *base.getElementsByTagName("*")]
	symbol_elements = [symbol, *symbol.getElementsByTagName("*")]
	# copies of inner IDs would collide
	if len(base_elements) != len(symbol_elements) or any(e.hasAttribute("id") for e in base_elements[1:]):
		return None

	positions = []
	for index, (a, b) in enumerate(zip(base_elements, symbol_elements)):
		if (a.tagName, len(_elements(a)), _text(a)) != (b.tagName, len(_elements(b)), _text(b)):
			return None
		skip = ("id",) if index == 0 else ()
		expected, found = ({k: v for k, v in e.attributes.items() if k not in skip} for e in (a, b))
		if expected != found:
			if index == 0 or "stroke-linecap" in expected or found != {**expected, "stroke-linecap": "round"}:
				return None
			positions.append(index - 1)
	return positions or None


def _remove(node):
	# together with its indentation
	before = node.previousSibling
	if before is not None and before.nodeType == before.TEXT_NODE and not before.data.strip():
		node.parentNode.removeChild(before)
	node.parentNode.removeChild(node)


def _append_indented(doc, parent, child):
	# keeps the indentation of the svgo output, "parent" is a <variant>, indented by 3 tabs
	if parent.lastChild is None:
		parent.appendChild(doc.createTextNode("\n" + "\t" * 3))
	parent.insertBefore(doc.createTextNode("\n" + "\t" * 4), parent.lastChild)
	parent.insertBefore(child, parent.lastChild)


def _compact(doc) -> dict[str, dict[str, int]]:
	"""
	Compacts the document in place. Returns how many variants of each option were compacted or kept.
	"""
	symbols = {s.getAttribute("id"): s for s in doc.getElementsByTagName("symbol")}
	report = {option: {"rebuilt": 0, "full drawing": 0, "full variant": 0} for option in DERIVED_OPTIONS}
	for component in doc.getElementsByTagName("component"):
		for option in DERIVED_OPTIONS:
			variants = {_option_names(v): v for v in _elements(component, "variant")}
			for options, variant in variants.items():
				if option not in options:
					continue
				base = variants.get(options - {option})
				# a variant which others are derived from has to stay, which can only happen with several options
				if base is None or _elements(variant, "derived") or _metadata(base) != _metadata(variant):
					report[option]["full variant"] += 1
					continue

				symbol_id = variant.getAttribute("for")
				entry = doc.createElement("derived")
				entry.setAttribute("option", option)
				entry.setAttribute("for", symbol_id)
				positions = _round_cap_positions(symbols[base.getAttribute("for")], symbols[symbol_id])
				if positions is None:
					report[option]["full drawing"] += 1
				else:
					entry.setAttribute("roundCaps", " ".join(map(str, positions)))
					_remove(symbols[symbol_id])
					report[option]["rebuilt"] += 1
				_append_indented(doc, base, entry)
				_remove(variant)

	for option, counts in report.items():
		if counts["rebuilt"] == 0:
			raise ConverterError(
				f"No drawing of the derived option '{option}' can be rebuilt from its base drawing. "
				"Check DERIVED_OPTIONS in settings.py and the format in compaction.py."
			)
	return report


def _expand(doc):
	"""
	Does the same as the app, to verify the compact document.
	"""
	symbols = {s.getAttribute("id"): s for s in doc.getElementsByTagName("symbol")}
	for entry in list(doc.getElementsByTagName("derived")):
		base = entry.parentNode
		if entry.hasAttribute("roundCaps"):
			source = symbols[base.getAttribute("for")]
			symbol = source.cloneNode(True)
			symbol.setAttribute("id", entry.getAttribute("for"))
			below = symbol.getElementsByTagName("*")
			for position in entry.getAttribute("roundCaps").split():
				below[int(position)].setAttribute("stroke-linecap", "round")
			source.parentNode.appendChild(symbol)

		variant = base.cloneNode(True)
		for child in _elements(variant, "derived"):
			variant.removeChild(child)
		variant.setAttribute("for", entry.getAttribute("for"))
		option = doc.createElement("option")
		option.setAttribute("name", entry.getAttribute("option"))
		variant.appendChild(option)
		base.parentNode.appendChild(variant)

	for entry in list(doc.getElementsByTagName("derived")):
		entry.parentNode.removeChild(entry)


def _content(doc) -> dict:
	"""
	Everything the app reads of the file, independent of the order of symbols, variants and options.
	"""
	result = {}
	for symbol in doc.getElementsByTagName("symbol"):
		result["symbol " + symbol.getAttribute("id")] = _canonical(symbol)
	for component in doc.getElementsByTagName("component"):
		name = f"component {component.getAttribute('tikz')} {component.getAttribute('type')}"
		variants = _elements(component, "variant")
		other = tuple(_canonical(c) for c in _elements(component) if c.tagName != "variant")
		# the app uses the first variant as the default one
		result[name] = (_canonical(component)[1], other, variants[0].getAttribute("for"))
		for variant in variants:
			result["variant " + variant.getAttribute("for")] = (name, _option_names(variant), _metadata(variant))
	return result


def compact_symbols(svg_content: str) -> str:
	"""
	Returns the compact version of the symbol database. It is only returned if expanding it gives the original one.
	"""
	doc = dom.parseString(svg_content.encode())
	report = _compact(doc)
	# minidom keeps the formatting, except for the line break after the XML declaration
	result = doc.toxml().replace("?><svg", "?>\n<svg", 1) + "\n"

	expanded = dom.parseString(result.encode())
	try:
		_expand(expanded)
	except (KeyError, IndexError) as error:
		raise ConverterError(f"The compact symbols can't be expanded: {type(error).__name__}: {error}") from error
	expected, found = _content(dom.parseString(svg_content.encode())), _content(expanded)
	if expected != found:
		wrong = sorted(key for key in expected.keys() | found.keys() if expected.get(key) != found.get(key))
		raise ConverterError(f"The compact symbols don't expand to the original ones: {', '.join(wrong[:5])}")

	for option, counts in report.items():
		print(
			f"Derived option '{option}': {counts['rebuilt']} variants are rebuilt by the app, "
			f"{counts['full drawing']} need their full drawing, {counts['full variant']} are kept in full."
		)
	return result
