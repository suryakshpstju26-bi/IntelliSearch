"""Memory-efficient Trie (Prefix Tree) implementation with per-node Top-K caching."""

from __future__ import annotations

import heapq
from dataclasses import dataclass
from typing import Any


@dataclass(slots=True)
class WordEntry:
    """Represents a word and its ranking metadata."""

    word: str
    popularity: float
    frequency: int = 1
    score_type: str = "corpus"

    def to_dict(self) -> dict[str, Any]:
        pop_value: int | float = (
            int(self.popularity) if float(self.popularity).is_integer() else round(self.popularity, 2)
        )
        return {
            "word": self.word,
            "popularity": pop_value,
            "frequency": self.frequency,
            "score_type": self.score_type,
        }


class TrieNode:
    """
    Compact Trie node storing only essential structural fields.

    - `children` stays None for leaf nodes to avoid empty dict allocations across
      hundreds of thousands of leaves.
    - `word_id` stores -1 for intermediate nodes or an integer index into the Trie's
      parallel word/popularity arrays for terminal nodes.
    - `top_k` stores integer word IDs rather than duplicated string/WordEntry objects.
    """

    __slots__ = ("children", "word_id", "subtree_word_count", "top_k")

    def __init__(self) -> None:
        self.children: dict[str, TrieNode] | None = None
        self.word_id: int = -1
        self.subtree_word_count: int = 0
        self.top_k: list[int] = []


class Trie:
    """
    Case-insensitive Prefix Tree optimized for large datasets (500K–1M+ words)
    with per-node Top-K suggestion caching.

    Each node maintains `top_k` (up to `top_k_size` integer word IDs) and
    `subtree_word_count`. Queries with `limit <= top_k_size` resolve in O(L)
    prefix traversal time without scanning the matching subtree.
    """

    def __init__(self, top_k_size: int = 10, duplicate_policy: str = "max") -> None:
        if top_k_size < 1:
            raise ValueError("top_k_size must be at least 1")
        if duplicate_policy not in {"max", "sum", "overwrite"}:
            raise ValueError("duplicate_policy must be 'max', 'sum', or 'overwrite'")
        self.top_k_size = top_k_size
        self.duplicate_policy = duplicate_policy
        self.root = TrieNode()
        self.word_count = 0
        self.node_count = 1
        self.max_depth = 0
        self.duplicates_merged = 0

        # Compact parallel storage indexed by integer word_id
        self._words: list[str] = []
        self._pops: list[float] = []
        self._freqs: list[int] = []
        self._score_types: list[str] = []

    @staticmethod
    def normalize_text(value: Any) -> str:
        """Safely normalize a word or prefix to stripped lowercase."""
        if not isinstance(value, str):
            return ""
        return value.strip().lower()

    def _entry_dict(self, wid: int) -> dict[str, Any]:
        pop = self._pops[wid]
        pop_value: int | float = int(pop) if float(pop).is_integer() else round(pop, 2)
        return {
            "word": self._words[wid],
            "popularity": pop_value,
            "frequency": self._freqs[wid],
            "score_type": self._score_types[wid],
        }

    def _word_entry(self, wid: int) -> WordEntry:
        return WordEntry(
            word=self._words[wid],
            popularity=self._pops[wid],
            frequency=self._freqs[wid],
            score_type=self._score_types[wid],
        )

    def _rank_key(self, wid: int) -> tuple[float, str]:
        return (-self._pops[wid], self._words[wid])

    def _update_node_top_k(self, node: TrieNode, wid: int) -> None:
        """Update a node's cached top_k list with a new or updated word_id."""
        top_k = node.top_k
        if wid in top_k:
            top_k.sort(key=self._rank_key)
            return

        if len(top_k) < self.top_k_size:
            top_k.append(wid)
            top_k.sort(key=self._rank_key)
            return

        # Fast reject if new entry ranks strictly lower than current K-th entry
        worst_wid = top_k[-1]
        if self._rank_key(wid) >= self._rank_key(worst_wid):
            return

        top_k.append(wid)
        top_k.sort(key=self._rank_key)
        del top_k[self.top_k_size :]

    def _recompute_node_top_k(self, node: TrieNode) -> None:
        """Recompute a node's top_k purely from its terminal value and direct children."""
        seen: set[int] = set()
        candidates: list[int] = []
        if node.word_id >= 0:
            seen.add(node.word_id)
            candidates.append(node.word_id)
        if node.children:
            for child in node.children.values():
                for wid in child.top_k:
                    if wid not in seen:
                        seen.add(wid)
                        candidates.append(wid)
        candidates.sort(key=self._rank_key)
        node.top_k = candidates[: self.top_k_size]

    def bulk_load(self, entries: list[WordEntry]) -> None:
        """
        High-speed, low-overhead bulk loader for large datasets (500K–1M+ words).

        By sorting unique entries once in descending popularity order before insertion,
        the first K words passing through any Trie node are guaranteed to be its exact
        Top-K entries—eliminating repeated per-node sorting during construction.
        """
        sorted_by_rank = sorted(entries, key=lambda e: (-e.popularity, e.word))

        root = self.root
        top_k_size = self.top_k_size
        words_arr = self._words
        pops_arr = self._pops
        freqs_arr = self._freqs
        types_arr = self._score_types
        node_count = self.node_count
        max_depth = self.max_depth
        word_count = self.word_count

        for entry in sorted_by_rank:
            word = entry.word
            if not word:
                continue

            wid = len(words_arr)
            words_arr.append(word)
            pops_arr.append(entry.popularity)
            freqs_arr.append(entry.frequency)
            types_arr.append(entry.score_type)

            current = root
            current.subtree_word_count += 1
            if len(current.top_k) < top_k_size:
                current.top_k.append(wid)

            for ch in word:
                children = current.children
                if children is None:
                    child = TrieNode()
                    current.children = {ch: child}
                    node_count += 1
                else:
                    child = children.get(ch)
                    if child is None:
                        child = TrieNode()
                        children[ch] = child
                        node_count += 1
                current = child
                current.subtree_word_count += 1
                if len(current.top_k) < top_k_size:
                    current.top_k.append(wid)

            current.word_id = wid
            word_count += 1
            if len(word) > max_depth:
                max_depth = len(word)

        self.node_count = node_count
        self.max_depth = max_depth
        self.word_count = word_count

    def insert(
        self,
        raw_word: str,
        popularity: float = 0,
        frequency: int = 1,
        score_type: str = "corpus",
    ) -> bool:
        """
        Insert a word character by character into the Trie.

        Returns True if a new unique word was added, False if skipped or merged as duplicate.
        """
        word = self.normalize_text(raw_word)
        if not word:
            return False

        pop = max(0.0, float(popularity))
        freq = max(1, int(frequency)) if frequency is not None else 1

        path: list[TrieNode] = [self.root]
        current = self.root
        for ch in word:
            if current.children is None:
                child = TrieNode()
                current.children = {ch: child}
                self.node_count += 1
            else:
                child = current.children.get(ch)
                if child is None:
                    child = TrieNode()
                    current.children[ch] = child
                    self.node_count += 1
            current = child
            path.append(current)

        is_new_word = current.word_id < 0
        old_popularity = 0.0 if is_new_word else self._pops[current.word_id]

        if is_new_word:
            wid = len(self._words)
            self._words.append(word)
            self._pops.append(pop)
            self._freqs.append(freq)
            self._score_types.append(score_type)
            current.word_id = wid
            self.word_count += 1
            if len(word) > self.max_depth:
                self.max_depth = len(word)
            for node in path:
                node.subtree_word_count += 1
        else:
            wid = current.word_id
            self.duplicates_merged += 1
            if self.duplicate_policy == "max":
                self._pops[wid] = max(old_popularity, pop)
                self._freqs[wid] += freq
            elif self.duplicate_policy == "sum":
                self._pops[wid] = old_popularity + pop
                self._freqs[wid] += freq
            else:  # overwrite
                self._pops[wid] = pop
                self._freqs[wid] = freq
                self._score_types[wid] = score_type

        if not is_new_word and self._pops[wid] < old_popularity:
            for node in reversed(path):
                if wid in node.top_k:
                    self._recompute_node_top_k(node)
        else:
            for node in path:
                self._update_node_top_k(node, wid)

        return is_new_word

    def _traverse_prefix(self, raw_prefix: str) -> tuple[str, TrieNode | None, int]:
        """Traverse to the node corresponding to raw_prefix. Returns (prefix, node, ops)."""
        prefix = self.normalize_text(raw_prefix)
        if not prefix:
            return "", None, 0

        current = self.root
        ops = 0
        for ch in prefix:
            ops += 1
            children = current.children
            if children is None:
                return prefix, None, ops
            current = children.get(ch)
            if current is None:
                return prefix, None, ops
        return prefix, current, ops

    def search_top_k(
        self,
        raw_prefix: str,
        limit: int | None = None,
        allow_empty: bool = False,
    ) -> dict[str, Any]:
        """
        Retrieve the top-ranked suggestions for a prefix.

        Uses cached per-node `top_k` in O(L) when `limit <= self.top_k_size`.
        Falls back to bounded heap traversal over the prefix subtree if `limit > self.top_k_size`.
        """
        effective_limit = self.top_k_size if limit is None else max(1, int(limit))
        prefix = self.normalize_text(raw_prefix)

        if not prefix:
            if not allow_empty:
                return {
                    "query": "",
                    "suggestions": [],
                    "total_matches": 0,
                    "prefix_ops": 0,
                    "nodes_visited": 0,
                    "words_examined": 0,
                    "used_top_k_cache": True,
                }
            return {
                "query": "",
                "suggestions": [self._entry_dict(wid) for wid in self.root.top_k[:effective_limit]],
                "total_matches": self.root.subtree_word_count,
                "prefix_ops": 0,
                "nodes_visited": 1,
                "words_examined": 0,
                "used_top_k_cache": True,
            }

        _, node, prefix_ops = self._traverse_prefix(prefix)
        if node is None:
            return {
                "query": prefix,
                "suggestions": [],
                "total_matches": 0,
                "prefix_ops": prefix_ops,
                "nodes_visited": prefix_ops,
                "words_examined": 0,
                "used_top_k_cache": True,
            }

        if effective_limit <= self.top_k_size:
            suggestions = [self._entry_dict(wid) for wid in node.top_k[:effective_limit]]
            return {
                "query": prefix,
                "suggestions": suggestions,
                "total_matches": node.subtree_word_count,
                "prefix_ops": prefix_ops,
                "nodes_visited": prefix_ops,
                "words_examined": 0,
                "used_top_k_cache": True,
            }

        collected_ids, nodes_visited = self._collect_subtree_ids(node)
        pops = self._pops
        words = self._words
        top_ids = heapq.nlargest(
            effective_limit,
            collected_ids,
            key=lambda wid: (pops[wid], words[wid]),
        )
        top_ids.sort(key=lambda wid: (-pops[wid], words[wid]))
        return {
            "query": prefix,
            "suggestions": [self._entry_dict(wid) for wid in top_ids[:effective_limit]],
            "total_matches": node.subtree_word_count,
            "prefix_ops": prefix_ops,
            "nodes_visited": prefix_ops + nodes_visited,
            "words_examined": len(collected_ids),
            "used_top_k_cache": False,
        }

    def _collect_subtree_ids(self, start_node: TrieNode) -> tuple[list[int], int]:
        """Collect all terminal word IDs in the subtree rooted at start_node."""
        results: list[int] = []
        nodes_visited = 0
        stack: list[TrieNode] = [start_node]
        while stack:
            node = stack.pop()
            nodes_visited += 1
            if node.word_id >= 0:
                results.append(node.word_id)
            if node.children:
                stack.extend(node.children.values())
        return results, nodes_visited

    def search_all(self, raw_prefix: str, allow_empty: bool = False) -> dict[str, Any]:
        """
        Retrieve ALL matching words under a prefix, sorted by descending popularity.
        """
        prefix = self.normalize_text(raw_prefix)
        if not prefix and not allow_empty:
            return {
                "query": "",
                "suggestions": [],
                "total_matches": 0,
                "prefix_ops": 0,
                "nodes_visited": 0,
                "words_examined": 0,
            }

        pops = self._pops
        words = self._words

        if not prefix and allow_empty:
            collected_ids, nodes_visited = self._collect_subtree_ids(self.root)
            collected_ids.sort(key=lambda wid: (-pops[wid], words[wid]))
            return {
                "query": "",
                "suggestions": [self._entry_dict(wid) for wid in collected_ids],
                "total_matches": len(collected_ids),
                "prefix_ops": 0,
                "nodes_visited": nodes_visited,
                "words_examined": len(collected_ids),
            }

        _, node, prefix_ops = self._traverse_prefix(prefix)
        if node is None:
            return {
                "query": prefix,
                "suggestions": [],
                "total_matches": 0,
                "prefix_ops": prefix_ops,
                "nodes_visited": prefix_ops,
                "words_examined": 0,
            }

        collected_ids, subtree_nodes = self._collect_subtree_ids(node)
        collected_ids.sort(key=lambda wid: (-pops[wid], words[wid]))
        return {
            "query": prefix,
            "suggestions": [self._entry_dict(wid) for wid in collected_ids],
            "total_matches": len(collected_ids),
            "prefix_ops": prefix_ops,
            "nodes_visited": prefix_ops + subtree_nodes,
            "words_examined": len(collected_ids),
        }

    def contains(self, raw_word: str) -> bool:
        """Check whether an exact word exists in the Trie."""
        _, node, _ = self._traverse_prefix(raw_word)
        return bool(node is not None and node.word_id >= 0)

    def visualize_prefix(
        self,
        raw_prefix: str,
        max_children: int = 5,
        max_subtree_depth: int = 4,
    ) -> dict[str, Any]:
        """
        Build a bounded tree visualization and step-by-step traversal trace for a prefix.
        Only extracts the local prefix path and highest-ranked neighboring branches so
        500K–1M+ word datasets render smoothly without sending the full Trie.
        """
        prefix = self.normalize_text(raw_prefix)

        def _node_pop(node: TrieNode) -> float:
            return self._pops[node.word_id] if node.word_id >= 0 else 0.0

        def _node_pop_display(node: TrieNode) -> int | float:
            pop = _node_pop(node)
            return int(pop) if float(pop).is_integer() else round(pop, 2)

        def _node_word(node: TrieNode) -> str | None:
            return self._words[node.word_id] if node.word_id >= 0 else None

        steps: list[dict[str, Any]] = [
            {
                "step": 0,
                "char": "ROOT",
                "prefix_so_far": "",
                "found": True,
                "is_end": self.root.word_id >= 0,
                "word": _node_word(self.root),
                "popularity": _node_pop_display(self.root),
                "subtree_word_count": self.root.subtree_word_count,
                "branch_count": len(self.root.children) if self.root.children else 0,
                "top_k": [self._entry_dict(wid) for wid in self.root.top_k[:5]],
            }
        ]

        current: TrieNode | None = self.root
        path_chars: list[str] = []
        found = True

        for idx, ch in enumerate(prefix, start=1):
            if current is None or current.children is None:
                found = False
                current = None
                steps.append(
                    {
                        "step": idx,
                        "char": ch,
                        "prefix_so_far": prefix[:idx],
                        "found": False,
                        "is_end": False,
                        "word": None,
                        "popularity": 0,
                        "subtree_word_count": 0,
                        "branch_count": 0,
                        "top_k": [],
                    }
                )
                continue

            next_node = current.children.get(ch)
            if next_node is None:
                found = False
                current = None
                steps.append(
                    {
                        "step": idx,
                        "char": ch,
                        "prefix_so_far": prefix[:idx],
                        "found": False,
                        "is_end": False,
                        "word": None,
                        "popularity": 0,
                        "subtree_word_count": 0,
                        "branch_count": 0,
                        "top_k": [],
                    }
                )
            else:
                current = next_node
                path_chars.append(ch)
                steps.append(
                    {
                        "step": idx,
                        "char": ch,
                        "prefix_so_far": prefix[:idx],
                        "found": True,
                        "is_end": current.word_id >= 0,
                        "word": _node_word(current),
                        "popularity": _node_pop_display(current),
                        "subtree_word_count": current.subtree_word_count,
                        "branch_count": len(current.children) if current.children else 0,
                        "top_k": [self._entry_dict(wid) for wid in current.top_k[:5]],
                    }
                )

        def _child_sort_key(kv: tuple[str, TrieNode]) -> tuple[float, str]:
            ch_key, child_node = kv
            top_pop = self._pops[child_node.top_k[0]] if child_node.top_k else _node_pop(child_node)
            return (-top_pop, ch_key)

        def build_subtree_view(
            node: TrieNode,
            node_char: str,
            node_prefix: str,
            depth_remaining: int,
            is_on_path: bool,
        ) -> dict[str, Any]:
            children_map = node.children or {}
            sorted_children = sorted(children_map.items(), key=_child_sort_key)
            children_payload: list[dict[str, Any]] = []
            if depth_remaining > 0:
                for ch_key, child_node in sorted_children[:max_children]:
                    children_payload.append(
                        build_subtree_view(
                            child_node,
                            ch_key,
                            node_prefix + ch_key,
                            depth_remaining - 1,
                            False,
                        )
                    )
            return {
                "id": node_prefix or "ROOT",
                "char": node_char,
                "prefix": node_prefix,
                "is_end": node.word_id >= 0,
                "word": _node_word(node),
                "popularity": _node_pop_display(node),
                "subtree_word_count": node.subtree_word_count,
                "on_path": is_on_path,
                "is_target": bool(prefix and node_prefix == prefix),
                "total_children": len(children_map),
                "top_k": [self._entry_dict(wid) for wid in node.top_k[:5]],
                "children": children_payload,
            }

        def build_path_tree(
            depth_idx: int,
            node: TrieNode,
            node_char: str,
            node_prefix: str,
        ) -> dict[str, Any]:
            target_ch = path_chars[depth_idx] if depth_idx < len(path_chars) else None
            if target_ch is None:
                return build_subtree_view(
                    node,
                    node_char,
                    node_prefix,
                    max_subtree_depth,
                    is_on_path=True,
                )

            children_map = node.children or {}
            sorted_children = sorted(
                children_map.items(),
                key=lambda kv: (
                    0 if kv[0] == target_ch else 1,
                    *_child_sort_key(kv),
                ),
            )
            children_payload: list[dict[str, Any]] = []
            limit_here = max(2, min(max_children, 4))
            for ch_key, child_node in sorted_children[:limit_here]:
                if ch_key == target_ch:
                    children_payload.append(
                        build_path_tree(depth_idx + 1, child_node, ch_key, node_prefix + ch_key)
                    )
                else:
                    children_payload.append(
                        build_subtree_view(
                            child_node,
                            ch_key,
                            node_prefix + ch_key,
                            1,
                            is_on_path=False,
                        )
                    )

            return {
                "id": node_prefix or "ROOT",
                "char": node_char,
                "prefix": node_prefix,
                "is_end": node.word_id >= 0,
                "word": _node_word(node),
                "popularity": _node_pop_display(node),
                "subtree_word_count": node.subtree_word_count,
                "on_path": True,
                "is_target": False,
                "total_children": len(children_map),
                "top_k": [self._entry_dict(wid) for wid in node.top_k[:5]],
                "children": children_payload,
            }

        tree_payload = build_path_tree(0, self.root, "ROOT", "")
        matches_result = (
            self.search_top_k(prefix, limit=20)
            if prefix
            else {"suggestions": [], "total_matches": 0, "prefix_ops": 0}
        )
        final_step = steps[-1] if steps else None

        return {
            "query": prefix,
            "found": found if prefix else True,
            "steps": steps,
            "tree": tree_payload,
            "matches": matches_result["suggestions"],
            "total_matches": matches_result["total_matches"],
            "traversal_summary": {
                "total_dataset_words": self.word_count,
                "prefix_length": len(prefix),
                "edges_traversed": len(path_chars),
                "subtree_candidates": final_step["subtree_word_count"] if (final_step and found) else 0,
                "top_k_cache_size": self.top_k_size,
                "cache_hit": bool(prefix and found),
            },
        }
