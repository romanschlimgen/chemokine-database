// Populates the navbar's "Receptor"/"Chemokine" dropdowns and the live
// search-box suggestions from the database. Shared by every page —
// loadDB()/queryAll() come from db.js, already loaded everywhere this is.
(function () {
  function escapeNavHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  // Extracts a name's trailing number (CXCL10 -> 10) so chemokine search
  // suggestions sort numerically rather than alphabetically, which would put
  // CXCL10 before CXCL4.
  function numericSuffix(name) {
    const m = name.match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }

  // Click-based (not hover) so it works the same on touch and desktop.
  document.querySelectorAll(".nav-dropdown").forEach((dropdown) => {
    const toggle = dropdown.querySelector(".nav-dropdown-toggle");
    const menu = dropdown.querySelector(".nav-dropdown-menu");
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      const isOpen = menu.classList.contains("open");
      document.querySelectorAll(".nav-dropdown-menu.open").forEach((m) => m.classList.remove("open"));
      if (!isOpen) menu.classList.add("open");
    });
  });

  const searchForm = document.getElementById("navSearchForm");
  const searchInput = document.getElementById("navSearchInput");
  const searchResults = document.getElementById("navSearchResults");

  // Populated once the database loads (below); empty until then, so typing
  // during that brief window just finds no suggestions rather than erroring.
  let searchIndex = [];
  let currentMatches = [];
  let activeIndex = -1;

  function closeSearchResults() {
    if (!searchResults) return;
    searchResults.classList.remove("open");
    searchResults.innerHTML = "";
    currentMatches = [];
    activeIndex = -1;
  }

  function renderSearchResults(matches) {
    currentMatches = matches;
    activeIndex = -1;
    if (!searchResults) return;
    if (!matches.length) {
      searchResults.innerHTML = '<div class="nav-search-empty">No matches</div>';
      searchResults.classList.add("open");
      return;
    }
    searchResults.innerHTML = matches
      .slice(0, 12)
      .map(
        (m, i) =>
          `<a href="${m.href}" data-index="${i}">${escapeNavHtml(m.name)}<span class="nav-search-type">${m.type}</span></a>`
      )
      .join("");
    searchResults.classList.add("open");
  }

  function setActive(newIndex) {
    if (!searchResults) return;
    const links = searchResults.querySelectorAll("a[data-index]");
    links.forEach((a) => a.classList.remove("active"));
    if (newIndex >= 0 && links[newIndex]) {
      links[newIndex].classList.add("active");
      links[newIndex].scrollIntoView({ block: "nearest" });
    }
    activeIndex = newIndex;
  }

  document.addEventListener("click", (event) => {
    document.querySelectorAll(".nav-dropdown-menu.open").forEach((m) => m.classList.remove("open"));
    if (searchForm && !searchForm.contains(event.target)) closeSearchResults();
  });

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      const q = searchInput.value.trim().toLowerCase();
      if (!q) {
        closeSearchResults();
        return;
      }
      const matches = searchIndex.filter(
        (m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)
      );
      renderSearchResults(matches);
    });

    searchInput.addEventListener("keydown", (event) => {
      if (!searchResults || !searchResults.classList.contains("open") || !currentMatches.length) return;
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActive(Math.min(activeIndex + 1, currentMatches.length - 1));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActive(Math.max(activeIndex - 1, 0));
      } else if (event.key === "Escape") {
        closeSearchResults();
      }
    });
  }

  if (searchForm) {
    searchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      if (activeIndex >= 0 && currentMatches[activeIndex]) {
        location.href = currentMatches[activeIndex].href;
        return;
      }
      const qRaw = searchInput.value.trim();
      if (!qRaw) return;
      const q = qRaw.toLowerCase();
      // Typing a receptor/chemokine's exact name or ID (e.g. "CXCR4") jumps
      // straight to its page. Otherwise, with several matches, there's
      // nothing more useful to do than let the open dropdown's list stand —
      // the user picks one from there.
      const exact = searchIndex.find((m) => m.id.toLowerCase() === q || m.name.toLowerCase() === q);
      if (exact) {
        location.href = exact.href;
        return;
      }
      if (currentMatches.length === 1) {
        location.href = currentMatches[0].href;
      }
    });
  }

  (async function populateNav() {
    const receptorMenu = document.getElementById("receptorMenu");
    const chemokineMenu = document.getElementById("chemokineMenu");

    let db;
    try {
      db = await loadDB();
    } catch (err) {
      return; // menus/search just stay empty if the database can't load
    }

    const receptorRows = queryAll(db, "SELECT receptor_id, name FROM receptors ORDER BY name");
    const chemokineRows = queryAll(db, "SELECT chemokine_id, name FROM chemokines ORDER BY name");

    function populate(menu, rows, hrefFor) {
      if (!menu) return;
      menu.innerHTML = rows.map((r) => `<a href="${hrefFor(r)}">${escapeNavHtml(r.name)}</a>`).join("");
    }

    // Both dropdowns go to that receptor's/chemokine's own dedicated page.
    populate(receptorMenu, receptorRows, (r) => `receptor.html?receptor=${encodeURIComponent(r.receptor_id)}`);
    populate(chemokineMenu, chemokineRows, (c) => `chemokine.html?chemokine=${encodeURIComponent(c.chemokine_id)}`);

    searchIndex = [
      ...receptorRows.map((r) => ({
        type: "Receptor",
        id: r.receptor_id,
        name: r.name,
        href: `receptor.html?receptor=${encodeURIComponent(r.receptor_id)}`,
      })),
      ...chemokineRows
        .slice()
        .sort((a, b) => numericSuffix(a.name) - numericSuffix(b.name))
        .map((c) => ({
          type: "Chemokine",
          id: c.chemokine_id,
          name: c.name,
          href: `chemokine.html?chemokine=${encodeURIComponent(c.chemokine_id)}`,
        })),
    ];
  })();
})();
