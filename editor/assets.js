// assets.js â€” asset browser sidebar UI.
// Reads state.manifest + state.filter + state.level; writes state.filter + state.selectedAsset.
// Layout:
//   Â§ BACKGROUNDS â€” background pack cards; clicking sets level.background
//   Â§ TILES & OBJECTS â€” existing tile/object grid with search + filters

import {
  state, subscribe,
  manifestCategories, filteredManifestItems, filteredBackgroundItems,
  currentLevelBackground,
  setFilterCategory, setFilterSearch, setSelectedAsset,
  setPurpleRooftopOnly, setBlueRooftopOnly, setHvacOnly, setNightCityRailOnly, setElectricOnly, setNeonRiseOnly, setNightCityWallOnly, setPipeOnly, setTraversalOnly, setBuildingOnly,
  setWarehouseOnly, setCoffeeBarOnly, setApartmentOnly, setMartOnly, setLibraryOnly, setElectronicsOnly, setCheckpointOnly, setChestOnly, setNpcOnly, setLitterOnly, setMiorOnly,
  setLevelBackground,
  setTool,
} from './state.js';
import { startAssetDrag } from './tools.js';

// Reset object for the pack quick-filters, DERIVED from state.filter rather than written out
// by hand. Chief 2026-10-03: the two reset sites below each listed 9 filter keys by hand, and
// adding the four building packs meant editing both — miss one and selecting Warehouse would
// leave Buildings set, ANDing two filters and showing nothing, with no error. Every pack
// filter key ends in "Only", so deriving it means a future filter is reset automatically and
// there is no list left to forget.
function clearedPackFilters(extra = {}) {
  const out = { category: 'all' };
  for (const k of Object.keys(state.filter)) if (k.endsWith('Only')) out[k] = false;
  return Object.assign(out, extra);
}

let root;
let searchInput;
let categorySelect;
let thumbGrid;
let statusEl;
let bgSectionEl;   // background section container (rebuilt on notify)
let filterCheckboxes = [];

// â”€â”€â”€ Background pack catalog â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Hardcoded pack registry so the section renders even before ASSET_MANIFEST loads.
const BG_PACKS = [
  {
    key:         'night-city-rail',
    label:       'Night City Rail',
    preview:     'assets/bg/night-city-rail/night-city-rail-v1/01-sky.png',
    description: '4-layer parallax â€¢ sky / track / train / front skyline',
    tag:         'night-city-rail',
  },
  {
    key:         'mior-district',
    label:       'MIOR District',
    preview:     'assets/bg/mior-district/far.png',
    description: '3-layer parallax • far city / mid towers / near skyline',
    tag:         'mior_district',
  },
];

export function mountAssetBrowser(container) {
  root = container;
  root.innerHTML = '';
  root.style.cssText += 'display:flex;flex-direction:column;gap:0;';

  // â”€â”€ Â§ BACKGROUNDS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const bgWrap = document.createElement('details');
  bgWrap.className = 'ab-backgrounds';
  bgWrap.style.cssText = 'border-bottom:1px solid #1c2a3a;padding:8px 8px 0;flex-shrink:0;';

  const bgHdr = document.createElement('summary');
  bgHdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;';
  const bgTitle = document.createElement('h3');
  bgTitle.className = 'ab-header';
  bgTitle.style.cssText = 'font-size:10px;letter-spacing:2px;color:#557;margin:0;';
  bgTitle.textContent = 'Background packs';
  bgHdr.appendChild(bgTitle);
  bgWrap.appendChild(bgHdr);

  bgSectionEl = document.createElement('div');
  bgSectionEl.id = 'bg-pack-list';
  bgWrap.appendChild(bgSectionEl);
  root.appendChild(bgWrap);

  // â”€â”€ Â§ TILES & OBJECTS â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const tileWrap = document.createElement('div');
  tileWrap.className = 'ab-library';
  tileWrap.style.cssText = 'flex:1;overflow-y:auto;padding:8px;min-height:0;';

  const tileHdr = document.createElement('h3');
  tileHdr.style.cssText = 'font-size:10px;letter-spacing:2px;color:#557;margin:0 0 6px;';
  tileHdr.textContent = 'Asset library';
  tileWrap.appendChild(tileHdr);

  // Search
  searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.placeholder = 'Search (e.g. roof, lamp, gate)';
  searchInput.className = 'ab-search';
  searchInput.setAttribute('aria-label', 'Search assets');
  searchInput.addEventListener('input', () => setFilterSearch(searchInput.value));
  tileWrap.appendChild(searchInput);

  // â”€â”€ Quick-filter row: pack checkboxes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const filterRow = document.createElement('div');
  filterRow.className = 'ab-pack-filters';
  filterRow.style.cssText = 'border:1px solid #1c2a3a;border-radius:3px;padding:5px 6px 4px;margin-bottom:6px;';

  const filterLbl = document.createElement('div');
  filterLbl.style.cssText = 'font-size:9px;letter-spacing:2px;color:#446;margin-bottom:4px;';
  filterLbl.textContent = 'Asset groups';
  filterRow.appendChild(filterLbl);

  const packFilters = [
    { id: 'ab-purple-rooftop-only', label: 'Purple Rooftop',   color: '#c9b', getter: () => !!state.filter.purpleRooftopOnly, setter: setPurpleRooftopOnly },
    { id: 'ab-blue-rooftop-only',   label: 'Blue Rooftop',     color: '#7be', getter: () => !!state.filter.blueRooftopOnly,   setter: setBlueRooftopOnly   },
    { id: 'ab-night-city-wall-only', label: 'Night City Wall', color: '#a6f', getter: () => !!state.filter.nightCityWallOnly, setter: setNightCityWallOnly },
  ];

  const extraFilters = [
    { id: 'ab-hvac-only',           label: 'HVAC',             color: '#aec', getter: () => !!state.filter.hvacOnly,          setter: setHvacOnly           },
    { id: 'ab-electric-only',       label: 'Electric',         color: '#ff6', getter: () => !!state.filter.electricOnly,     setter: setElectricOnly       },
    { id: 'ab-neon-rise-only',      label: 'Neon Rise',        color: '#f6b', getter: () => !!state.filter.neonRiseOnly,    setter: setNeonRiseOnly       },
    { id: 'ab-pipe-only',           label: 'Pipes',            color: '#9cf', getter: () => !!state.filter.pipeOnly,        setter: setPipeOnly           },
    { id: 'ab-building-only',       label: 'Buildings',        color: '#c9f', getter: () => !!state.filter.buildingOnly,    setter: setBuildingOnly       },
    // CHIEF 2026-10-03: "i dont see check box filters for warehouse, coffee bar, apartment,
    // and mart". One chip per night-city building pack. Buildings above still shows all 20
    // together; these narrow to the 4 (or 8) pieces of a single structure.
    // Labels are Chief's words. The TAGS behind Apartment and Mart are 'abandoned' and
    // 'convenience_store' — see the predicate comments in state.js.
    { id: 'ab-warehouse-only',      label: 'Warehouse',        color: '#cb9', getter: () => !!state.filter.warehouseOnly,   setter: setWarehouseOnly      },
    { id: 'ab-coffee-bar-only',     label: 'Coffee Bar',       color: '#e9a', getter: () => !!state.filter.coffeeBarOnly,   setter: setCoffeeBarOnly      },
    { id: 'ab-apartment-only',      label: 'Apartment',        color: '#9cb', getter: () => !!state.filter.apartmentOnly,   setter: setApartmentOnly      },
    { id: 'ab-mart-only',           label: 'Mart',             color: '#bc9', getter: () => !!state.filter.martOnly,        setter: setMartOnly           },
    { id: 'ab-library-only',        label: 'Library',          color: '#b9f', getter: () => !!state.filter.libraryOnly,     setter: setLibraryOnly        },
    { id: 'ab-electronics-only',    label: "Garry's Electronics", color: '#8cf', getter: () => !!state.filter.electronicsOnly, setter: setElectronicsOnly },
    { id: 'ab-traversal-only', label: 'Traversal', color: '#8fd', getter: () => !!state.filter.traversalOnly, setter: setTraversalOnly },
    { id: 'ab-player', label: 'Player', color: '#c9f', getter: () => state.filter.category === 'player', setter: v => setFilterCategory(v ? 'player' : 'all') },
    { id: 'ab-enemies', label: 'Enemies', color: '#f79', getter: () => state.filter.category === 'enemy', setter: v => setFilterCategory(v ? 'enemy' : 'all') },
    { id: 'ab-checkpoint-only', label: 'Checkpoint', color: '#4f8', getter: () => !!state.filter.checkpointOnly, setter: setCheckpointOnly },
    { id: 'ab-chest-only', label: 'Chests', color: '#fc6', getter: () => !!state.filter.chestOnly, setter: setChestOnly },
    { id: 'ab-npc-only', label: 'NPCs', color: '#bbf', getter: () => !!state.filter.npcOnly, setter: setNpcOnly },
    { id: 'ab-litter-only', label: 'Trash/Litter', color: '#a8b0a0', getter: () => !!state.filter.litterOnly, setter: setLitterOnly },
    { id: 'ab-mior-only', label: 'MIOR District', color: '#ff8a3c', getter: () => !!state.filter.miorOnly, setter: setMiorOnly },
  ];

  filterCheckboxes = [];
  // Diel 12-27: asset groups listed alphabetically by their shown label.
  const byLabel = (a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
  for (const cfg of [...packFilters, ...extraFilters].sort(byLabel)) {
    const row = document.createElement('label');
    row.style.cssText = `display:flex;align-items:center;gap:6px;font-size:11px;color:${cfg.color};margin:1px 0;user-select:none;cursor:pointer;`;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.id = cfg.id;
    box.checked = cfg.getter();
    box.addEventListener('change', () => {
      const checked = box.checked;
      // Each quick filter selects one asset group; changing groups must not
      // leave a stale pack/category restriction hiding the requested assets.
      Object.assign(state.filter, clearedPackFilters());
      cfg.setter(checked);
    });
    filterCheckboxes.push({box, cfg});
    row.appendChild(box);
    row.appendChild(Object.assign(document.createElement('span'), { textContent: cfg.label }));
    filterRow.appendChild(row);
  }
  tileWrap.appendChild(filterRow);

  // Category dropdown
  categorySelect = document.createElement('select');
  categorySelect.className = 'ab-category';
  categorySelect.setAttribute('aria-label', 'Asset type');
  categorySelect.addEventListener('change', () => setFilterCategory(categorySelect.value));
  tileWrap.appendChild(categorySelect);
  const clear = document.createElement('button');
  clear.className = 'ab-clear';
  clear.textContent = 'Clear filters';
  clear.addEventListener('click', () => {
    Object.assign(state.filter, clearedPackFilters());
    searchInput.value = '';
    setFilterSearch('');
  });
  tileWrap.appendChild(clear);

  // Status
  statusEl = document.createElement('div');
  statusEl.className = 'ab-status';
  tileWrap.appendChild(statusEl);

  // Thumbnail grid
  thumbGrid = document.createElement('div');
  thumbGrid.className = 'ab-grid';
  tileWrap.appendChild(thumbGrid);

  root.appendChild(tileWrap);
  root.appendChild(bgWrap);

  subscribe(refresh);
  refresh();
}

function refresh() {
  if (!root) return;
  for (const {box, cfg} of filterCheckboxes) box.checked = cfg.getter();
  _refreshBgSection();
  _populateCategories();
  _populateThumbs();
}

// â”€â”€ Background section â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function _refreshBgSection() {
  if (!bgSectionEl) return;
  const activePack = currentLevelBackground();
  bgSectionEl.innerHTML = '';

  for (const pack of BG_PACKS) {
    const card = document.createElement('div');
    const isActive = activePack === pack.key;
    card.style.cssText = [
      'display:flex;align-items:center;gap:7px;',
      'padding:5px 6px;margin-bottom:5px;border-radius:3px;cursor:pointer;',
      'border:1px solid ' + (isActive ? '#44ccff' : '#1c2a3a') + ';',
      'background:' + (isActive ? '#0a1a28' : '#0d1119') + ';',
    ].join('');
    card.title = isActive ? `Active: ${pack.label} â€” click to remove` : `Set background: ${pack.label}`;

    // Preview thumbnail
    const thumb = document.createElement('img');
    thumb.src = pack.preview;
    thumb.style.cssText = 'width:52px;height:30px;object-fit:cover;image-rendering:pixelated;flex-shrink:0;border:1px solid #2a3a4a;';

    // Labels
    const info = document.createElement('div');
    info.style.cssText = 'min-width:0;flex:1;';
    const nameEl = document.createElement('div');
    nameEl.style.cssText = 'font-size:10px;font-family:monospace;color:' + (isActive ? '#44ccff' : '#cdd') + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:bold;';
    nameEl.textContent = pack.label;
    const descEl = document.createElement('div');
    descEl.style.cssText = 'font-size:9px;color:#557;font-family:monospace;margin-top:1px;';
    descEl.textContent = pack.description;
    info.appendChild(nameEl);
    info.appendChild(descEl);

    // Active badge or select badge
    const badge = document.createElement('div');
    badge.style.cssText = 'font-size:8px;font-family:monospace;padding:2px 5px;border-radius:2px;flex-shrink:0;';
    if (isActive) {
      badge.style.cssText += 'background:#003040;color:#44ccff;border:1px solid #44ccff;';
      badge.textContent = 'ON';
    } else {
      badge.style.cssText += 'background:#1a2030;color:#557;border:1px solid #2a3448;';
      badge.textContent = 'OFF';
    }

    card.appendChild(thumb);
    card.appendChild(info);
    card.appendChild(badge);

    card.addEventListener('click', () => {
      setLevelBackground(isActive ? null : pack.key);
    });

    // Preview layers button
    const layersBtn = document.createElement('button');
    layersBtn.style.cssText = 'font-size:8px;font-family:monospace;padding:2px 5px;background:#0d1420;color:#779;border:1px solid #2a3448;cursor:pointer;margin-top:3px;width:100%;text-align:left;';
    layersBtn.textContent = 'â–¼ ' + (pack.expanded ? 'hide layers' : 'show layers');
    layersBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      pack.expanded = !pack.expanded;
      _refreshBgSection();
    });

    const cardWrap = document.createElement('div');
    cardWrap.appendChild(card);
    cardWrap.appendChild(layersBtn);

    // Layer thumbnails (expandable)
    if (pack.expanded) {
      const layerItems = filteredBackgroundItems(pack.tag);
      if (layerItems.length) {
        const layerGrid = document.createElement('div');
        layerGrid.style.cssText = 'display:grid;grid-template-columns:repeat(2,1fr);gap:3px;margin-top:3px;margin-bottom:5px;';
        for (const it of layerItems) {
          const lc = document.createElement('div');
          lc.style.cssText = 'background:#0d1119;border:1px solid #1c2a3a;padding:3px;text-align:center;';
          const li = document.createElement('img');
          li.src = it.path;
          li.style.cssText = 'width:100%;height:38px;object-fit:cover;image-rendering:pixelated;';
          const ll = document.createElement('div');
          ll.style.cssText = 'font-size:8px;color:#557;font-family:monospace;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
          ll.textContent = it.name.replace('bg_ncr_', '');
          lc.appendChild(li);
          lc.appendChild(ll);
          layerGrid.appendChild(lc);
        }
        cardWrap.appendChild(layerGrid);
      }
    }

    bgSectionEl.appendChild(cardWrap);
  }

  // "None" option â€” only shown if something is active
  if (activePack) {
    const noneRow = document.createElement('div');
    noneRow.style.cssText = 'text-align:right;margin-bottom:5px;';
    const noneBtn = document.createElement('button');
    noneBtn.style.cssText = 'font-size:9px;font-family:monospace;padding:2px 7px;background:transparent;color:#779;border:1px solid #2a3448;cursor:pointer;';
    noneBtn.textContent = 'âœ• remove background';
    noneBtn.addEventListener('click', () => setLevelBackground(null));
    noneRow.appendChild(noneBtn);
    bgSectionEl.appendChild(noneRow);
  }
}

// â”€â”€ Tiles & objects section â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
function _populateCategories() {
  if (!categorySelect) return;
  const cats = manifestCategories().filter(c => c !== 'background'); // BG lives in its own section
  if (!cats.length) { categorySelect.innerHTML = '<option value="all">(loading...)</option>'; return; }
  const current = state.filter.category;
  categorySelect.innerHTML = '';
  const count = state.manifest ? state.manifest.items.filter(i => i.category !== 'background').length : 0;
  const optAll = Object.assign(document.createElement('option'), { value: 'all', textContent: `All asset types (${count})` });
  categorySelect.appendChild(optAll);
  const names = { enemy: 'Enemies', tile: 'Terrain tiles', decoration: 'Scenery', electrical: 'Electric', object: 'Objects', player: 'Player', npc: 'NPCs' };
  const shown = c => names[c] || c;
  // Diel 12-27: asset types listed alphabetically by their shown name ("All" stays first).
  for (const c of [...cats].sort((a, b) => shown(a).localeCompare(shown(b), undefined, { sensitivity: 'base' }))) {
    const cnt = state.manifest.items.filter(i => i.category === c).length;
    categorySelect.appendChild(Object.assign(document.createElement('option'), { value: c, textContent: `${shown(c)} (${cnt})` }));
  }
  categorySelect.value = cats.includes(current) ? current : 'all';
}

function _populateThumbs() {
  if (!thumbGrid) return;
  const items = filteredManifestItems();
  statusEl.textContent = `${items.length} shown`;
  thumbGrid.innerHTML = '';
  const cap = Math.min(items.length, 400);
  for (let i = 0; i < cap; i++) {
    const it = items[i];
    const isSelected = state.selectedAsset && (state.selectedAsset.id === it.id || state.selectedAsset.path === it.path);
    const cell = document.createElement('div');
    cell.className = 'ab-cell' + (isSelected ? ' selected' : '');
    cell.tabIndex = 0;
    cell.setAttribute('role', 'button');
    cell.setAttribute('aria-label', `Choose ${it.name}`);
    cell.setAttribute('aria-pressed', String(!!isSelected));
    cell.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setTool('place'); setSelectedAsset(it); }
    });
    const tipParts = [it.name, `${it.category}  ${it.width}Ã—${it.height}`, it.path];
    if (it.raw && it.raw.notes) tipParts.push('â€” ' + it.raw.notes);
    if (it.isAnimation && !it.raw?.spawnsKind) tipParts.push('(animation â€” placement disabled in Phase 1)');
    if (it.source === 'disk-index') tipParts.push('(from disk â€” not yet in Aki manifest)');
    cell.title = tipParts.join('\n');
    cell.addEventListener('click', () => { document.activeElement?.blur?.(); setTool('place'); setSelectedAsset(it); });
    cell.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      document.activeElement?.blur?.();
      console.info('[drag] mousedown on', it.id);
      setSelectedAsset(it);
      startAssetDrag(it, e);
    });
    const previewPath = it.isAnimation
      ? it.path.replace('{dir}', 'east').replace('{n}', '000')
      : it.path;
    const img = document.createElement('img');
    img.src = previewPath;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.className = 'ab-thumb';
    img.draggable = false;
    cell.appendChild(img);
    const label = document.createElement('div');
    label.className = 'ab-label';
    label.textContent = it.name.replace(/^env_rt_/, 'Purple ').replace(/^env_bt_/, 'Blue ').replace(/^prop_ncp_/, '').replace(/_/g, ' ');
    cell.appendChild(label);
    thumbGrid.appendChild(cell);
  }
  if (items.length > cap) {
    const more = document.createElement('div');
    more.className = 'ab-status';
    more.textContent = `(+${items.length - cap} more â€” refine filter)`;
    thumbGrid.appendChild(more);
  }
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'ab-empty';
    empty.textContent = 'No matching assets. Try another search or clear the filters.';
    thumbGrid.appendChild(empty);
  }
}
