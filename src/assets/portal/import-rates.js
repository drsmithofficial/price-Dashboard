// Loaded on demand so document review adds no work to the login page.
export function openList({ api, dialog, icon, esc, money, fieldSearch, toast, rateLabel, current, pick, add, setDialogBack, newFile }) {
  const d = dialog(
    'Upload PI or Excel',
    `
    <input type="file" accept=".pdf,.xlsx,.xls,.csv" id="rate-file" hidden>
    <div class="file-start">
      <button type="button" class="drop" data-file>
        ${icon('upload-cloud')}<strong>Choose a file or drop it here</strong>
        <small>PI PDF, Excel (.xlsx or .xls) or CSV · Up to 15 MB</small>
      </button>
      <p>We’ll match product names with your catalogue and show current selling prices. Prices in the file won’t change your saved rates.</p>
      <button class="outline" data-resume hidden>Return to upload results</button>
    </div>
    <div class="lookup-progress" role="status" hidden></div>
    <div class="lookup-error" role="alert" hidden></div>
    <div class="file-results" hidden>
      <div class="spread"><b class="file-title"></b><button type="button" class="link" data-file>Change file</button></div>
      <div class="spread">
        <div class="match-stats"></div>
        <button type="button" class="outline" id="list-currency">${icon('globe')}<span></span></button>
      </div>
      <div class="lookup-tools">
        ${fieldSearch('find-line', 'Search uploaded items')}
        <select aria-label="Filter results">
          <option value="all">All items</option><option value="rated">Matched</option>
          <option value="review">Choose a variant</option><option value="manual">No rate</option>
        </select>
        <form class="batch-margin"><label>Margin %<input type="number" min="15" step="1" value="25" required></label>
        <button class="outline" title="Apply to all catalogue items in this file">Apply</button></form>
      </div>
      <small class="rate-info"></small>
      <div class="lookup-actions">
        <label><input type="checkbox" class="all-rated"> Select all matched items</label>
        <small class="lookup-range"></small>
        <button class="icon previous" aria-label="Previous page">${icon('chevron-left')}</button>
        <button class="icon next" aria-label="Next page">${icon('chevron-right')}</button>
      </div>
      <div class="lookup-lines"></div>
      <div class="lookup-footer"><small></small><button type="button" class="primary">${icon('plus')}Add to quotation</button></div>
    </div>`,
    true
  );
  d.classList.add('lookup-dialog');
  const find = (s) => d.querySelector(s);
  const input = find('#rate-file'),
    drop = find('.drop'),
    status = find('.lookup-progress'),
    problem = find('.lookup-error');
  const filter = find('select'),
    query = find('#find-line'),
    form = find('.batch-margin'),
    selectAll = find('.all-rated');
  const results = find('.file-results'),
    list = find('.lookup-lines'),
    confirm = find('.lookup-footer button');
  const resume = find('[data-resume]');
  d.stepName = 'upload';
  function uploadStep() {
    d.stepName = 'upload';
    results.hidden = true;
    status.hidden = true;
    find('.file-start').hidden = false;
    resume.hidden = !rows.length;
    setDialogBack(d, d.originLabel);
  }
  function resultsStep() {
    d.stepName = 'upload results';
    resume.textContent = 'Return to upload results';
    find('.file-start').hidden = true;
    status.hidden = true;
    results.hidden = false;
    setDialogBack(d, 'upload', uploadStep);
  }
  let rows = [],
    catalog = new Map(),
    inDraft = new Set(),
    offset = 0,
    margin = null,
    busy = false;
  const pageSize = 35;
  const product = (r) => catalog.get(r.id);
  const rated = (r) => product(r)?.amount != null;
  const group = (r) => (rated(r) ? 'rated' : r.id || !r.options.length || r.custom ? 'manual' : 'review');
  const existing = (r) => r.id && inDraft.has(r.id);
  function showError(text) {
    problem.hidden = !text;
    problem.textContent = text;
  }
  function syncFooter() {
    const selected = rows.filter((r) => r.checked);
    const ready = rows.filter((r) => rated(r) && !existing(r));
    const count = ready.filter((r) => r.checked).length;
    selectAll.disabled = !ready.length;
    selectAll.checked = !!ready.length && count === ready.length;
    selectAll.indeterminate = count > 0 && count < ready.length;
    const manual = selected.filter((r) => !rated(r)).length;
    find('.lookup-footer small').textContent = selected.length + ' selected' + (manual ? ' · ' + manual + ' need a selling price' : '');
    confirm.disabled = busy || !selected.length;
  }
  function displayRate(p) {
    return p?.amount == null ? 'No rate' : money(p.amount);
  }
  function suggestion(p) {
    return `<button class="suggested" data-product="${esc(p.id)}" type="button"><span>${esc(p.name)} <small>${esc(p.id)}</small></span><strong>${esc(displayRate(p))}</strong></button>`;
  }
  function renderRow(r) {
    const p = product(r),
      added = existing(r);
    const variants = r.options.map((id) => catalog.get(id)).filter(Boolean);
    const price = p?.amount != null;
    const state = added
      ? 'Already in draft'
      : price
        ? p.shared
          ? 'Confirmed price'
          : p.margin + '% margin'
        : p
          ? 'No rate saved'
          : r.custom
            ? 'Enter on quotation'
            : variants.length
              ? 'Choose the correct variant'
              : 'No catalogue match';
    const options = variants.slice(0, 3).map(suggestion).join('');
    return `<article data-index="${r.index}" class="lookup-line ${group(r)}">
      <input type="checkbox" class="choose" aria-label="Select ${esc(r.name)}" ${r.checked ? 'checked' : ''} ${added || (!p && !r.custom) ? 'disabled' : ''}>
      <div class="file-item"><b>${esc(r.name)}</b><small>${esc(r.source)}${r.qty ? ' · Qty ' + esc(r.qty) : ''}</small>
      <span class="match-label">${esc(state)}</span></div>
      <div class="lookup-match">
        ${p ? `<div class="chosen"><span>${esc(p.name)}<small>${esc(p.id)}</small></span><strong>${esc(displayRate(p))}</strong></div>` : r.custom ? '' : options}
        <div class="row">
          <button class="link" type="button" data-find>${p || r.custom ? 'Change product' : variants.length > 3 ? 'See all ' + variants.length + ' variants' : 'Search catalogue'}</button>
          ${!p && !r.custom ? '<button class="link" type="button" data-manual>Use as custom item</button>' : ''}
        </div>
      </div></article>`;
  }
  function draw(reset = false) {
    if (reset) offset = 0;
    const counts = { rated: 0, review: 0, manual: 0 };
    const term = query.value.trim().toLowerCase();
    const visible = rows.filter((r) => {
      const type = group(r);
      counts[type]++;
      return (
        (filter.value === 'all' || filter.value === type) &&
        [r.name, product(r)?.name, product(r)?.id].some((text) => text?.toLowerCase().includes(term))
      );
    });
    if (offset >= visible.length) offset = 0;
    find('.match-stats').innerHTML =
      `<strong>${rows.length} items</strong><span>${counts.rated} matched</span><span>${counts.review} to review</span><span>${counts.manual} without rates</span>`;
    find('#list-currency span').textContent = current().currency;
    find('.lookup-range').textContent = visible.length
      ? offset + 1 + '–' + Math.min(offset + pageSize, visible.length) + ' of ' + visible.length
      : 'No items';
    find('.previous').disabled = offset === 0;
    find('.next').disabled = offset + pageSize >= visible.length;
    find('.rate-info').innerHTML = rateLabel() + ' · Unit prices only. Confirmed prices stay fixed.';
    list.innerHTML =
      visible
        .slice(offset, offset + pageSize)
        .map(renderRow)
        .join('') || '<p>No items match this filter.</p>';
    if (reset) list.scrollTop = 0;
    syncFooter();
  }
  async function refresh() {
    const { currency, items, fx, existing } = current();
    if (!currency) return;
    inDraft = existing;
    let products = items;
    if (margin !== null) {
      // Search can select products outside the suggested variants.
      const result = await api('prices', { currency, margins: Object.fromEntries(items.map((p) => [p.id, margin])) });
      if (result.fx.rate !== fx.rate) throw Error('The exchange rate changed. Reselect the currency before continuing.');
      products = result.items;
    }
    catalog = new Map(products.map((p) => [p.id, p]));
    resultsStep();
    draw();
  }
  async function setCurrency() {
    pick(async () => {
      if (d.open) await refresh();
    });
  }
  async function process(file) {
    if (!file || busy) return;
    showError('');
    const format = file.name.split('.').pop().toLowerCase();
    if (!['xlsx', 'xls', 'pdf', 'csv'].includes(format) || !file.size || file.size > 15 * 1024 * 1024) {
      showError('Choose a nonempty PDF, Excel or CSV file up to 15 MB.');
      return;
    }
    busy = true;
    results.hidden = true;
    find('.file-start').hidden = true;
    status.hidden = false;
    status.textContent = 'Reading ' + file.name + ' and matching catalogue items…';
    try {
      const result = await api('lookup?format=' + format, file);
      if (!d.open) return;
      newFile();
      rows = result.rows.map((r, index) => ({ ...r, index, checked: false }));
      margin = null;
      query.value = '';
      filter.value = 'all';
      offset = 0;
      form.reset();
      find('.file-title').textContent = file.name;
      const begin = async () => {
        if (!d.open) return;
        const { items, existing } = current();
        const available = new Set(items.filter((p) => p.amount != null).map((p) => p.id));
        for (const r of rows) r.checked = available.has(r.id) && !existing.has(r.id);
        await refresh();
        list.scrollTop = 0;
      };
      resume.onclick = () => {
        showError('');
        if (current().currency) resultsStep();
        else pick(begin);
      };
      if (!current().currency) {
        uploadStep();
        resume.textContent = 'Choose currency to see rates';
        pick(begin);
      } else await begin();
    } catch (e) {
      uploadStep();
      showError(e.message);
    } finally {
      busy = false;
      syncFooter();
    }
  }
  d.querySelectorAll('[data-file]').forEach((b) => (b.onclick = () => input.click()));
  input.onchange = () => {
    const f = input.files[0];
    input.value = '';
    process(f);
  };
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add('dragging');
  };
  drop.ondragleave = () => drop.classList.remove('dragging');
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove('dragging');
    process(e.dataTransfer.files[0]);
  };
  find('#list-currency').onclick = setCurrency;
  query.oninput = filter.onchange = () => draw(true);
  find('.next').onclick = () => {
    offset += pageSize;
    draw();
    list.scrollTop = 0;
  };
  find('.previous').onclick = () => {
    offset = Math.max(0, offset - pageSize);
    draw();
    list.scrollTop = 0;
  };
  selectAll.onchange = () => {
    for (const r of rows) if (rated(r) && !existing(r)) r.checked = selectAll.checked;
    draw();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const old = margin;
    busy = true;
    syncFooter();
    try {
      margin = Number(form.querySelector('input').value);
      await refresh();
      showError('');
    } catch (err) {
      margin = old;
      showError(err.message);
    } finally {
      busy = false;
      syncFooter();
    }
  };
  function choose(r, id) {
    r.id = id;
    r.custom = !id;
    r.checked = !existing(r);
    if (id && !r.options.includes(id)) r.options.push(id);
    draw();
  }
  function search(r) {
    const popup = dialog(
      'Match product',
      `<p>${esc(r.name)}</p>${fieldSearch('variant-query', 'Search all products by name')}<div class="options"></div>`
    );
    const box = popup.querySelector('input'),
      choices = popup.querySelector('.options');
    const show = () => {
      const q = box.value.toLowerCase().trim();
      const found =
        q || !r.options.length
          ? [...catalog.values()].filter((p) => p.name.toLowerCase().includes(q))
          : r.options.map((id) => catalog.get(id)).filter(Boolean);
      choices.innerHTML = found.map(suggestion).join('') || '<p>No matching products.</p>';
    };
    box.oninput = show;
    show();
    box.focus();
    choices.onclick = (e) => {
      const el = e.target.closest('[data-product]');
      if (el) {
        popup.close();
        choose(r, el.dataset.product);
      }
    };
  }
  list.onchange = (e) => {
    if (!e.target.matches('.choose')) return;
    const r = rows[e.target.closest('article').dataset.index];
    r.checked = e.target.checked;
    syncFooter();
  };
  list.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const r = rows[b.closest('article').dataset.index];
    if (b.hasAttribute('data-find')) search(r);
    else if (b.hasAttribute('data-manual')) choose(r, '');
    else if (b.dataset.product) choose(r, b.dataset.product);
  };
  confirm.onclick = async () => {
    if (busy) return;
    const lines = rows
      .filter((r) => r.checked)
      .map((r) => {
        const p = product(r);
        return {
          id: p?.id || '',
          name: p?.name || r.name,
          amount: p?.amount ?? '',
          margin: p?.margin ?? null,
          shared: p?.shared || false,
          image: ''
        };
      });
    busy = true;
    syncFooter();
    const scroll = list.scrollTop,
      dialogScroll = d.scrollTop;
    const reopen = async () => {
      document.body.append(d);
      d.showModal();
      await refresh();
      list.scrollTop = scroll;
      confirm.innerHTML = icon('check') + 'Update quotation';
      d.scrollTop = dialogScroll;
    };
    try {
      await add(lines, reopen);
    } catch (e) {
      toast(e.message);
    } finally {
      busy = false;
      syncFooter();
    }
  };
}
