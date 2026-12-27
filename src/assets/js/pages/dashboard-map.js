'use strict';

// The signed-out dashboard has no layout. Wait for a visible map before measuring it.
document.addEventListener('swm:map-ready', function () {
  // Both the relief tiles and the vector paths use one map unit per degree.
  const project = (lon, lat) => [180 + lon, 90 - lat];
  const map = new jsVectorMap({
    selector: '#world-map-markers',
    map: 'india-gulf',
    zoomMax: 80,
    zoomAnimate: false,
    regionStyle: {
      initial: {
        fill: '#ffffff',
        fillOpacity: 0,
        stroke: '#4a4945',
        strokeOpacity: 0.54,
        strokeWidth: 0.75,
        strokeLinejoin: 'round',
        vectorEffect: 'non-scaling-stroke'
      },
      hover: { fill: '#4099ff', fillOpacity: 0.36, stroke: '#075ba8', strokeOpacity: 1 }
    },
    onLoaded(instance) {
      // v1.6 needs an initialized tooltip for touch gestures even when names are hidden.
      instance.params.showTooltip = false;
    }
  });

  const layer = map.container.querySelector('#jvm-regions-group');
  function addTerrain(file, west, north, width, height) {
    const image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    const [x, y] = project(west, north);
    image.setAttribute('href', '../assets/images/map/' + file);
    image.setAttribute('x', x);
    image.setAttribute('y', y);
    image.setAttribute('width', width);
    image.setAttribute('height', height);
    image.setAttribute('pointer-events', 'none');
    layer.insertBefore(image, layer.querySelector('path'));
  }
  addTerrain('earth.webp', -180, 90, 360, 180);
  addTerrain('india-gulf.webp', 26, 52, 96, 60);

  // Keep the country outline behind the individual, independently hoverable states.
  const outline = { stroke: '#153f62', strokeWidth: 1.9, strokeOpacity: 1 };
  map.regions.IN.element.setStyle({ ...outline, pointerEvents: 'none' });
  map.regions.AE.element.setStyle({ ...outline, fill: '#13bcab', fillOpacity: 0.45 });
  for (const [code, region] of Object.entries(map.regions)) {
    if (!code.startsWith('IN-')) continue;
    region.element.setStyle({
      fill: '#ffdc84',
      fillOpacity: 0.12,
      stroke: '#443f56',
      strokeWidth: 0.9,
      strokeOpacity: 0.86
    });
  }

  function fitRegionalView() {
    const { clientWidth, clientHeight } = map.container;
    if (!clientWidth || !clientHeight) return;
    map.updateSize();
    map.setFocus({ regions: ['AE', 'IN'] });
    // jsVectorMap fits edge to edge. Leave room for the coastlines and island groups.
    map._setScale(map.scale * 0.9, clientWidth / 2, clientHeight / 2);
  }

  // Addresses, Google place IDs and area coordinates from https://www.drsmith.co.in/contact-form.
  // Keep Google's destination query separate when it differs from the published postal address.
  const locations = [
    {
      name: 'Jhajjar',
      address: 'Plot No. 20, Street No. H, Sector 2B, Model Economic Township Limited, Village Dadri Toe, Tehsil Badli, District Jhajjar, Haryana, India.',
      lat: 28.61,
      lon: 76.66,
      placement: 'left'
    },
    {
      name: 'Kapashera, New Delhi',
      address: 'Plot No. 75/02, Shri Sai Complex, Ground Floor, Opp. Nimity Building - 108, Behind IGL CNG Pump, Kapashera Border, New Delhi – 110037.',
      lat: 28.5169521,
      lon: 77.0832624,
      placement: 'bottom',
      query: 'Surgical Wholesale Mart Pvt.Ltd.',
      placeId: 'ChIJ_8WF9rgZDTkR7TN_UMBWNPM'
    },
    {
      name: 'Patna',
      address: 'Yadav Bhawan, Near Shiv Mandir, Zero Mile Badi Pahari, Ward No. - 56, Distt. - Patna - 800030, Bihar (INDIA)',
      lat: 25.5838947,
      lon: 85.1922789,
      placement: 'top',
      query: 'Surgical Wholesale Mart Pvt. Ltd. (Dr Smith)',
      placeId: 'ChIJ3cApeepZ7TkR3axsohKJ-mk'
    },
    {
      name: 'Kolkata',
      address: 'Garia Boral, Main Road, School Math Khan, Para Bonhooghly-1, No Gram Panchayat, District South-24, Parganas, Kolkata-700103 (INDIA)',
      lat: 22.43162,
      lon: 88.3715373,
      placement: 'right',
      query: 'Surgical Wholesale Mart Pvt Ltd',
      placeId: 'ChIJCz7oSaNxAjoRRHusYLNsp-8'
    },
    {
      name: 'Varanasi',
      address: 'Akhri Bypass, Gt Road, District Varanasi-221011 (U.P.)',
      lat: 25.28,
      lon: 82.97,
      placement: 'bottom'
    },
    {
      name: 'Guwahati',
      address: '7 Tarun Nagar, bye Lane No-2, Under P.S. Bhangagarh, District of Kamrup - 781005, Guwahati (Assam)',
      lat: 26.16,
      lon: 91.78,
      placement: 'right',
      query: 'Tarun Nagar, Guwahati, Assam, India'
    },
    {
      name: 'Nagpur',
      address: 'Nagpur, Maharashtra, India.',
      lat: 21.15,
      lon: 79.09,
      placement: 'left'
    },
    {
      name: 'Sharjah',
      address: 'Q4-223, Warehouse Number, Saif Zone, Sharjah, UAE',
      lat: 25.3458882,
      lon: 55.4887422,
      placement: 'right',
      query: 'Surgical Wholesale Mart FZC',
      placeId: 'ChIJYfl05ctZXz4RJInbYfUNX54'
    },
    {
      name: 'Daryaganj, Delhi',
      address: 'Plot No. 47, Near Hindi Park, Daryaganj, Delhi – 110002, India.',
      lat: 28.64,
      lon: 77.24,
      placement: 'right'
    },
    {
      name: 'Bhagirath Place, Delhi',
      address: 'Bhagirath Place, Delhi, India.',
      lat: 28.66,
      lon: 77.23,
      placement: 'top'
    }
  ];

  const overlay = document.querySelector('.map-locations');
  const template = document.getElementById('map-location-template');
  const status = document.getElementById('location-status');
  let active, popper, closeTimer, statusTimer;

  function mapsLink(place, directions) {
    const field = directions ? 'destination' : 'query';
    const params = new URLSearchParams({ api: '1', [field]: place.query || place.address });
    if (place.placeId) params.set(field + '_place_id', place.placeId);
    return 'https://www.google.com/maps/' + (directions ? 'dir' : 'search') + '/?' + params;
  }

  function notify(message) {
    clearTimeout(statusTimer);
    status.textContent = message;
    statusTimer = setTimeout(() => { status.textContent = ''; }, 3500);
  }

  async function shareLocation(url) {
    let copied = false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch {
      // Direct file opens and non-secure local servers may lack the Clipboard API.
      const field = document.createElement('textarea');
      field.value = url;
      field.readOnly = true;
      field.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      const previous = document.activeElement;
      previous.parentElement.appendChild(field);
      field.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        field.remove();
        previous.focus({ preventScroll: true });
      }
    }
    if (copied) notify('Paste this location anywhere to share this location.');
    else window.prompt('Copy this Google Maps link to share the location.', url);
  }

  function closeLocation() {
    clearTimeout(closeTimer);
    if (!active) return;
    popper.destroy();
    active.panel.hidden = true;
    active.dot.setAttribute('aria-expanded', 'false');
    active.item.classList.remove('is-open');
    active = null;
  }

  function openLocation(pin) {
    clearTimeout(closeTimer);
    if (active === pin) return;
    closeLocation();
    active = pin;
    pin.item.classList.add('is-open');
    pin.dot.setAttribute('aria-expanded', 'true');
    pin.panel.hidden = false;
    const padding = { top: 72, bottom: 12, left: 12, right: 12 };
    popper = Popper.createPopper(pin.dot, pin.panel, {
      placement: window.innerWidth < 576 ? 'top' : pin.placement,
      modifiers: [
        { name: 'offset', options: { offset: [0, 7] } },
        { name: 'flip', options: { padding, fallbackPlacements: ['bottom', 'top', 'right', 'left'] } },
        { name: 'preventOverflow', options: { padding } },
        { name: 'arrow', options: { padding: 15 } }
      ]
    });
  }

  const pins = locations.map((place, index) => {
    const item = template.content.firstElementChild.cloneNode(true);
    const dot = item.querySelector('.location-dot');
    const panel = item.querySelector('.location-popover');
    const pin = { item, dot, panel, placement: place.placement, coords: project(place.lon, place.lat) };
    panel.id = 'location-' + index;
    dot.setAttribute('aria-label', place.name);
    dot.setAttribute('aria-controls', panel.id);
    panel.setAttribute('aria-label', place.name);
    panel.querySelector('.location-name').textContent = place.name;
    panel.querySelector('address').textContent = place.address;
    panel.querySelector('a').href = mapsLink(place, true);
    panel.querySelector('button').addEventListener('click', () => shareLocation(mapsLink(place, false)));

    // The dot and its popover share one hover boundary, including the arrow and gap.
    item.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'touch') openLocation(pin);
    });
    item.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'touch' && active === pin) closeTimer = setTimeout(closeLocation, 140);
    });
    dot.addEventListener('click', () => openLocation(pin));
    dot.addEventListener('focus', () => {
      if (dot.matches(':focus-visible')) openLocation(pin);
    });
    item.addEventListener('focusout', (event) => {
      if (active === pin && !item.contains(event.relatedTarget) && !item.matches(':hover')) closeLocation();
    });
    overlay.appendChild(item);
    return pin;
  });

  document.addEventListener('pointerdown', (event) => {
    if (active && !active.item.contains(event.target)) closeLocation();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !active) return;
    if (active.item.contains(document.activeElement)) active.dot.focus({ preventScroll: true });
    closeLocation();
  });

  function positionLocations() {
    const { clientWidth, clientHeight } = map.container;
    const points = [];
    for (const pin of pins) {
      const { x, y } = map.getMarkerPosition(pin);
      pin.item.hidden = x < 0 || y < 0 || x > clientWidth || y > clientHeight;
      if (pin.item.hidden) {
        if (pin === active) closeLocation();
      } else {
        points.push({ pin, x, y, anchorX: x, anchorY: y });
      }
    }

    // At regional scale several Delhi offices project onto the same few pixels.
    // Spread coincident pins toward their popovers, then resolve remaining collisions.
    const directions = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
    for (const point of points) {
      let nearest = 10;
      for (const other of points) {
        if (point === other) continue;
        nearest = Math.min(nearest, Math.hypot(point.anchorX - other.anchorX, point.anchorY - other.anchorY));
      }
      const [dx, dy] = directions[point.pin.placement];
      point.x += (10 - nearest) * dx;
      point.y += (10 - nearest) * dy;
    }
    for (let pass = 0; pass < 10; pass++) {
      let settled = true;
      for (let i = 0; i < points.length; i++) {
        const a = points[i];
        for (const b of points.slice(i + 1)) {
          const dx = b.x - a.x, dy = b.y - a.y;
          const distance = Math.hypot(dx, dy);
          if (distance >= 19.9) continue;
          const push = (20 - distance) / 2;
          const angle = Math.atan2(dy, dx);
          const x = Math.cos(angle) * push, y = Math.sin(angle) * push;
          a.x -= x;
          a.y -= y;
          b.x += x;
          b.y += y;
          settled = false;
        }
      }
      if (settled) break;
    }
    for (const { pin, x, y, anchorX, anchorY } of points) {
      const left = Math.min(clientWidth - 9, Math.max(9, x));
      const top = Math.min(clientHeight - 9, Math.max(9, y));
      const dx = anchorX - left, dy = anchorY - top;
      pin.item.style.left = left + 'px';
      pin.item.style.top = top + 'px';
      pin.item.style.setProperty('--line-length', Math.hypot(dx, dy) + 'px');
      pin.item.style.setProperty('--line-angle', Math.atan2(dy, dx) + 'rad');
    }
    if (active) popper.update();
  }

  // jsVectorMap changes the SVG transform for dragging, touch, zoom and resizing.
  new MutationObserver(positionLocations).observe(layer, { attributes: true, attributeFilter: ['transform'] });
  positionLocations();

  if (window.ResizeObserver) {
    new ResizeObserver(fitRegionalView).observe(map.container);
  } else {
    fitRegionalView();
    window.addEventListener('resize', fitRegionalView);
  }
}, { once: true });
