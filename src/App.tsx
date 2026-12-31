import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { SEED, baseId, resolveItem, type Category, type Product } from "./data/catalog";
import { AdminDesk } from "./components/AdminDesk";
import { DetailModal, EnquiryModal } from "./components/Overlays";
import { ProductCard } from "./components/ProductCard";
import { CartDrawer, CartIcon } from "./components/CartDrawer";
import { Checkout } from "./components/Checkout";
import { OrdersPanel } from "./components/OrdersPanel";
import { OrderScreen } from "./components/OrderScreen";
import { Logo, ProductImage } from "./components/bits";
import { Reveal, trackPointer, useReveal } from "./components/Reveal";
import { AccountMenu, AdminKeyPrompt, AuthModal } from "./components/AuthModal";
import { EMPTY_AUTH, authMode, fetchSession, lockAdmin, logOut, type AuthSnapshot } from "./lib/auth";
import { INITIAL_SERVER, probeServer, type ServerStatus } from "./lib/api";
import { STATUS_META, forgetAccountOrders, isConfirmed, isOpen, loadOrders, refreshOrders, type OrderRecord } from "./lib/orders";
import { addToCart, loadCart, saveCart, type CartLine } from "./lib/shop";
import {
  FALLBACK_RATE,
  formatInr,
  formatRate,
  loadRate,
  type Currency,
  type RateInfo,
} from "./lib/money";
import { fetchEnquiries, fetchShop, loadDesk, loadLocalSettings, publishCatalogue, saveDesk, saveEnquiries, sendEnquiry, type Enquiry, type ShopSettings } from "./lib/store";

type Filter = "all" | "featured" | Category;
type Sort = "catalogue" | "low" | "high";
type Tab = "home" | "items";

const TABS: { id: Tab; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "items", label: "Items" },
];

/** The tab named in the address bar. `#catalogue` keeps old links working. */
function tabFromHash(): Tab {
  const hash = window.location.hash.replace(/^#\/?/, "").toLowerCase();
  return hash === "items" || hash === "catalogue" ? "items" : "home";
}

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All listings" },
  { id: "fruit", label: "Fruits" },
  { id: "special", label: "Special items" },
  { id: "gamepass", label: "Gamepasses" },
  { id: "box", label: "Chromatic boxes" },
  { id: "featured", label: "Featured" },
];

export default function App() {
  const initial = useMemo(() => loadDesk(), []);
  const [products, setProducts] = useState<Product[]>(initial.products);
  const [enquiries, setEnquiries] = useState<Enquiry[]>(initial.enquiries);
  const [deskEmail, setDeskEmail] = useState(initial.deskEmail);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("catalogue");
  const [currency, setCurrency] = useState<Currency>("INR");
  const [rate, setRate] = useState<RateInfo>(FALLBACK_RATE);
  // Accounts. The admin desk needs the owner's login AND the admin secret key.
  const [auth, setAuth] = useState<AuthSnapshot>(EMPTY_AUTH);
  const [authReady, setAuthReady] = useState(false);
  const [authOpen, setAuthOpen] = useState<"login" | "signup" | null>(null);
  const [keyPromptOpen, setKeyPromptOpen] = useState(false);
  const admin = Boolean(auth.user?.isAdmin) && auth.adminUnlocked;
  const [deskOpen, setDeskOpen] = useState(false);
  const [detail, setDetail] = useState<Product | null>(null);
  const [enquiryFor, setEnquiryFor] = useState<Product | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [clock, setClock] = useState("");

  // Commerce state
  const [cart, setCart] = useState<CartLine[]>(() => loadCart());
  const [orders, setOrders] = useState<OrderRecord[]>(() => loadOrders());
  const [gateway, setGateway] = useState<ServerStatus>(INITIAL_SERVER);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [settings, setSettings] = useState<ShopSettings>(loadLocalSettings);

  useEffect(() => saveCart(cart), [cart]);

  useEffect(() => {
    let cancelled = false;
    probeServer().then((status) => {
      if (!cancelled) setGateway(status);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Server accounts when the API is up; this browser's accounts otherwise.
  const mode = authMode(gateway);

  // Restore the signed-in session once we know which mode applies.
  useEffect(() => {
    if (gateway.checking) return;
    let cancelled = false;
    fetchSession(mode)
      .then((next) => {
        if (!cancelled) setAuth(next);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setAuthReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gateway.checking, mode]);

  // The desk never stays open for anyone who is not the unlocked owner.
  useEffect(() => {
    if (!admin) setDeskOpen(false);
  }, [admin]);

  // The live catalogue, stock and settings are shared by the server; pick up the admin's changes.
  const shopLoaded = useRef(false);
  const loadShop = useCallback(async () => {
    try {
      const shop = await fetchShop();
      shopLoaded.current = true;
      setProducts(shop.products);
      setSettings(shop.settings);
      setDeskEmail(shop.settings.deskEmail ?? "");
    } catch {
      /* keep showing the last known catalogue */
    }
  }, []);
  useEffect(() => {
    if (mode !== "server" || admin) return;
    void loadShop();
    window.addEventListener("focus", loadShop);
    return () => window.removeEventListener("focus", loadShop);
  }, [mode, admin, loadShop]);

  // Admin edits go live for everyone, once typing pauses.
  const publishTimer = useRef(0);
  const editProducts = useCallback(
    (next: Product[]) => {
      // Never overwrite the live catalogue from a copy that did not come from it.
      if (mode === "server" && !shopLoaded.current) {
        setToast("The live catalogue has not loaded. Refresh the page and try again.");
        return;
      }
      setProducts(next);
      if (mode !== "server") return;
      window.clearTimeout(publishTimer.current);
      publishTimer.current = window.setTimeout(() => {
        publishCatalogue(next).catch((error) =>
          setToast(`Not saved: ${error instanceof Error ? error.message : "the server could not be reached."}`),
        );
      }, 500);
    },
    [mode],
  );

  // Follow the customer's orders. When the admin confirms a payment, open that order.
  const ordersRef = useRef(orders);
  const checkOrders = useCallback(async () => {
    try {
      const next = await refreshOrders(mode);
      const confirmed = next.find((order) => {
        const before = ordersRef.current.find((item) => item.id === order.id);
        return before && !isConfirmed(before.status) && isConfirmed(order.status);
      });
      ordersRef.current = next;
      setOrders(next);
      if (confirmed) {
        setToast(`${confirmed.id}: payment confirmed.`);
        setOrdersOpen(false);
        setOrderId(confirmed.id);
      }
    } catch {
      /* try again on the next round */
    }
  }, [mode]);
  const following = orders.some((order) => isOpen(order.status) && order.status !== "awaiting_payment");
  const checkingPayment = orders.some((order) => order.status === "checking");
  useEffect(() => {
    if (!authReady) return;
    void checkOrders();
  }, [authReady, checkOrders, auth.user?.id]);
  useEffect(() => {
    // The admin's own screen should not be interrupted by orders being confirmed on it.
    if (!authReady || !following || deskOpen) return;
    // Quick while a payment is being checked, slow otherwise, and never in a hidden tab:
    // the free plan has a daily allowance of requests shared by every customer.
    const check = () => document.visibilityState === "visible" && void checkOrders();
    const id = window.setInterval(check, checkingPayment ? 15000 : 60000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, [authReady, following, checkingPayment, deskOpen, checkOrders]);

  // Enquiries belong to the shop, so only the unlocked admin loads them.
  useEffect(() => {
    if (mode !== "server") return;
    if (admin && deskOpen) fetchEnquiries().then(setEnquiries).catch(() => setToast("Could not load enquiries."));
    else setEnquiries([]);
  }, [mode, admin, deskOpen]);
  function changeEnquiries(next: Enquiry[]) {
    const before = enquiries;
    setEnquiries(next);
    if (mode !== "server") return;
    saveEnquiries(before, next).catch((error) => {
      setEnquiries(before);
      setToast(error instanceof Error ? error.message : "Could not save that change.");
    });
  }

  const handleAdd = useCallback(
    (product: Product) => {
      setCart((current) => addToCart(current, product.id, 1));
      setToast(`${product.name} added to cart.`);
    },
    [],
  );

  const cartCount = cart.reduce((sum, line) => sum + (resolveItem(line.id, products) ? line.qty : 0), 0);

  /** Switch tab, keep the address bar in step so Back/Forward work, and start at the top. */
  const goTo = useCallback((next: Tab) => {
    setTab(next);
    const hash = `#${next}`;
    if (window.location.hash !== hash) {
      try {
        window.history.pushState(null, "", hash);
      } catch {
        /* sandboxed previews may refuse history changes; the tab still switches */
      }
    }
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, []);

  // Back / Forward and hand-edited links move between tabs too.
  useEffect(() => {
    const sync = () => setTab(tabFromHash());
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);

  /** Searching always lands on the Items tab, where the results are shown. */
  function handleSearch(value: string) {
    setQuery(value);
    if (value.trim() && tab !== "items") goTo("items");
  }

  // The navigation bar gains depth once the page is scrolled.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    // Other people's enquiries are never written to this device.
    saveDesk(products, mode === "server" ? [] : enquiries, deskEmail);
  }, [products, enquiries, deskEmail, mode]);

  useEffect(() => {
    let cancelled = false;
    loadRate().then((next) => {
      if (!cancelled) setRate(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const tick = () =>
      setClock(
        new Date().toLocaleTimeString("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
        }),
      );
    tick();
    const id = window.setInterval(tick, 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDetail(null);
        setEnquiryFor(null);
        setKeyPromptOpen(false);
        setAuthOpen(null);
        setOrderId(null);
        setOrdersOpen(false);
      }
      if (event.key === "/" && !event.metaKey && !event.ctrlKey) {
        const target = event.target as HTMLElement | null;
        if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
        event.preventDefault();
        document.getElementById("catalogue-search")?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = products.filter((item) => {
      if (filter === "featured" ? !item.featured : filter !== "all" && item.category !== filter) return false;
      if (!q) return true;
      const hay = [item.name, item.officialName, item.sku, ...item.aliases].join(" ").toLowerCase();
      return hay.includes(q);
    });
    list = [...list].sort((a, b) => {
      if (sort === "low") return a.priceInr - b.priceInr || a.order - b.order;
      if (sort === "high") return b.priceInr - a.priceInr || a.order - b.order;
      return a.order - b.order;
    });
    return list;
  }, [products, query, filter, sort]);

  const fruitCount = products.filter((item) => item.category === "fruit").length;
  const specialCount = products.filter((item) => item.category === "special").length;
  const hero = ["dragon-west", "dragon-east", "kitsune", "galaxy-kit"]
    .map((id) => products.find((item) => item.id === id))
    .filter((item): item is Product => Boolean(item));

  /** Only the owner's account reaches this. Without the key it asks for it first. */
  function openAdmin(id?: string) {
    if (!auth.user?.isAdmin) return;
    setFocusId(id ?? null);
    if (admin) setDeskOpen(true);
    else setKeyPromptOpen(true);
  }

  async function handleLogout() {
    await logOut(mode).catch(() => undefined);
    setAuth(EMPTY_AUTH);
    const kept = forgetAccountOrders(mode);
    ordersRef.current = kept;
    setOrders(kept);
    setOrderId(null);
    setDeskOpen(false);
    setKeyPromptOpen(false);
    setToast("Logged out.");
  }

  async function handleLockAdmin() {
    const next = await lockAdmin(mode).catch(() => ({ user: auth.user, adminUnlocked: false }));
    setAuth(next);
    setDeskOpen(false);
    setToast("Admin desk locked.");
  }

  const openOrder = orders.find((order) => order.id === orderId);
  const activeOrder = orders.find((order) => isOpen(order.status));
  /** Used while the admin desk is open: keep the list fresh without opening an order over it. */
  async function checkOrdersQuietly() {
    const next = await refreshOrders(mode).catch(() => null);
    if (!next) return;
    ordersRef.current = next;
    setOrders(next);
  }

  const detailLive = detail ? resolveItem(detail.id, products) ?? detail : null;
  const enquiryLive = enquiryFor ? resolveItem(enquiryFor.id, products) ?? enquiryFor : null;

  return (
    <div className="min-h-screen text-zinc-100">
      <header data-scrolled={scrolled} className="nav-shell sticky top-0 z-30">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <a
            href="#home"
            onClick={(event) => {
              event.preventDefault();
              goTo("home");
            }}
            className="flex items-center gap-2.5"
          >
            <Logo />
            <span>
              <span className="font-display block text-lg font-extrabold leading-none tracking-tight">BLOXXY</span>
              <span className="font-desk text-[10px] tracking-[0.28em] text-cyan-300">SHOP</span>
            </span>
          </a>

          <div className="tabs ml-auto md:ml-0" role="tablist" aria-label="Shop sections" data-tab={tab}>
            {TABS.map((item) => (
              <button
                key={item.id}
                id={`tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                aria-controls="tab-panel"
                onClick={() => goTo(item.id)}
                className="tab"
              >
                {item.label}
                {item.id === "items" && <span className="tab-count">{visible.length}</span>}
              </button>
            ))}
          </div>

          <label className="order-last min-w-[220px] flex-1 md:order-none">
            <span className="sr-only">Search by product name</span>
            <span className="relative block">
              <input
                id="catalogue-search"
                enterKeyHint="search"
                value={query}
                onChange={(e) => handleSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && tab !== "items") goTo("items");
                }}
                placeholder="Search by product name"
                className="w-full rounded-full border border-white/10 bg-white/5 px-4 py-2.5 pr-16 text-sm outline-none placeholder:text-zinc-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-2 py-1 text-xs text-zinc-400 hover:text-white"
                >
                  Clear
                </button>
              )}
            </span>
          </label>

          <div className="ml-auto flex items-center gap-2">
            <div className="flex rounded-full border border-cyan-300/30 bg-black/40 p-1" role="group" aria-label="Currency switcher">
              {(["INR", "USD"] as Currency[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={currency === code}
                  onClick={() => setCurrency(code)}
                  className={`rounded-full px-3 py-1.5 font-desk text-xs tracking-wide ${
                    currency === code ? "bg-cyan-300 text-black" : "text-cyan-100"
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setOrdersOpen(true)}
              className="hidden rounded-full border border-white/12 px-3 py-1.5 text-sm text-zinc-200 hover:border-cyan-300/40 sm:inline-flex"
            >
              My orders
              {orders.length > 0 && <span className="ml-1.5 font-desk text-xs text-cyan-300">{orders.length}</span>}
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`Open cart, ${cartCount} items`}
              className="relative inline-flex items-center gap-2 rounded-full border border-cyan-300/40 bg-cyan-400/10 px-3 py-1.5 text-sm text-cyan-50 transition hover:bg-cyan-400/20"
            >
              <CartIcon className="h-4 w-4" />
              <span className="hidden sm:inline">Cart</span>
              {cartCount > 0 && (
                <span
                  key={cartCount}
                  className="pop price-num flex h-5 min-w-5 items-center justify-center rounded-full bg-cyan-300 px-1 font-desk text-[11px] font-bold text-black"
                >
                  {cartCount}
                </span>
              )}
            </button>

            {/* Shown only while the shop owner's account is signed in. */}
            {auth.user?.isAdmin && (
              <button
                type="button"
                onClick={() => openAdmin()}
                className="rounded-full border border-violet-300/40 px-3 py-1.5 text-sm text-violet-100 hover:border-violet-200"
              >
                {admin ? "Admin" : "Admin desk"}
              </button>
            )}

            {!authReady ? (
              <span className="h-9 w-24 animate-pulse rounded-full border border-white/10 bg-white/[0.04]" aria-hidden="true" />
            ) : auth.user ? (
              <AccountMenu
                user={auth.user}
                adminUnlocked={admin}
                onOrders={() => setOrdersOpen(true)}
                onAdmin={() => openAdmin()}
                onLockAdmin={handleLockAdmin}
                onLogout={handleLogout}
              />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setAuthOpen("login")}
                  className="rounded-full border border-white/12 px-3 py-1.5 text-sm text-zinc-100 hover:border-cyan-300/40"
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => setAuthOpen("signup")}
                  className="btn-primary rounded-full px-3.5 py-1.5 text-sm font-semibold text-white"
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="top">
        {/* One panel; its contents change with the selected tab and animate in. */}
        <div key={tab} id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="tab-in">
        {tab === "home" && (
        <section className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.15fr_0.85fr] lg:py-16">
          <div>
            <p className="enter inline-flex flex-wrap items-center gap-x-2.5 rounded-xl border border-cyan-300/20 bg-cyan-400/[0.06] px-3.5 py-2 font-desk text-[11px] uppercase tracking-[0.2em] text-cyan-200 sm:tracking-[0.26em]">
              <span className="live-dot h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300" aria-hidden="true" />
              Catalogue ready{" "}
              · {clock || "--:--"} IST
            </p>
            <h1 className="font-display mt-5 text-[2.75rem] font-bold leading-[0.98] tracking-tight text-white sm:text-7xl">
              <span className="line-mask">
                <span className="line-rise" style={{ "--d": "90ms" } as CSSProperties}>
                  Every item.
                </span>
              </span>
              <span className="line-mask">
                <span className="line-rise text-aurora" style={{ "--d": "210ms" } as CSSProperties}>
                  Its own card.
                </span>
              </span>
            </h1>
            <p
              className="enter mt-6 max-w-xl text-base leading-relaxed text-zinc-300 sm:text-lg"
              style={{ "--d": "340ms" } as CSSProperties}
            >
              BLOXXY SHOP lists {fruitCount} fruits and {specialCount} specials at locked rupee prices. Dragon West and
              Dragon East are separate. Choose a physical or permanent fruit, pay by UPI QR, or send an enquiry. Flip the nav to USD —
              the INR figure never moves.
            </p>
            <div className="enter mt-8 flex flex-wrap gap-3" style={{ "--d": "440ms" } as CSSProperties}>
              <a
                href="#items"
                onClick={(event) => {
                  event.preventDefault();
                  setFilter("fruit");
                  goTo("items");
                }}
                className="rounded-full btn-primary px-5 py-3 text-sm font-semibold text-white"
              >
                Browse fruits
              </a>
              <a
                href="#items"
                onClick={(event) => {
                  event.preventDefault();
                  setFilter("special");
                  goTo("items");
                }}
                className="btn-ghost rounded-full border border-cyan-300/40 px-5 py-3 text-sm font-medium text-cyan-50"
              >
                Special items
              </a>
            </div>
            <dl className="enter mt-9 grid max-w-lg grid-cols-3 gap-3" style={{ "--d": "540ms" } as CSSProperties}>
              <Stat k="Fruits" v={String(fruitCount)} />
              <Stat k="Specials" v={String(specialCount)} />
              <Stat k="INR / USD" v={formatRate(rate.usdPerInr)} />
            </dl>
          </div>

          <div className="enter relative isolate" style={{ "--d": "280ms" } as CSSProperties}>
            <span className="halo" aria-hidden="true" />
          <div className="hud-card relative overflow-hidden rounded-[2rem] p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <p className="font-desk text-[10px] uppercase tracking-[0.24em] text-cyan-200">Vault preview</p>
              <span className="rounded-full border border-emerald-300/30 px-2 py-1 font-desk text-[10px] text-emerald-200">
                {rate.live ? "LIVE RATE" : "CACHED RATE"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(hero.length ? hero : SEED.slice(0, 4)).map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setFilter("all");
                    setQuery(item.name);
                    goTo("items");
                  }}
                  className="icon-well tile rounded-2xl border border-white/10 p-3 text-left"
                >
                  <div className="float-y h-28" style={{ "--d": `${i * -1.4}s` } as CSSProperties}>
                    <ProductImage src={item.image} alt={item.name} />
                  </div>
                  <p className="mt-2 truncate font-display text-sm font-bold">{item.name}</p>
                  <p className="price-num text-xs text-zinc-400">{formatInr(item.priceInr)}</p>
                </button>
              ))}
            </div>
            <p className="mt-4 text-xs leading-relaxed text-zinc-400">
              1 INR = {formatRate(rate.usdPerInr)} USD · {rate.source}. Display conversion only. Catalogue rupees stay
              as listed.
            </p>
          </div>
          </div>
        </section>
        )}

        {tab === "items" && (
        <section id="catalogue" className="mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <Reveal className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="font-desk text-[10px] uppercase tracking-[0.28em] text-violet-200">Catalogue</p>
              <h2 className="font-display text-3xl font-bold">Individual listings</h2>
              <p className="mt-1 text-sm text-zinc-400">
                Showing {visible.length} of {products.length} cards. Nothing on this desk is bundled into a shared card.
              </p>
              {query.trim() && (
                <p className="pop mt-3 inline-flex max-w-full items-center gap-2 rounded-full border border-cyan-300/25 bg-cyan-400/[0.06] py-1 pl-3.5 pr-1 text-sm text-cyan-50">
                  <span className="truncate">Results for “{query.trim()}”</span>
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="shrink-0 rounded-full px-2.5 py-1 text-xs text-cyan-200 hover:bg-white/10 hover:text-white"
                  >
                    Clear search
                  </button>
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`rounded-full px-3.5 py-2 text-sm ${
                    filter === item.id
                      ? "bg-white text-black"
                      : "border border-white/10 text-zinc-300 hover:border-cyan-300/40"
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <label className="ml-auto flex items-center gap-2 text-sm text-zinc-400">
                <span className="sr-only">Sort</span>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as Sort)}
                  className="rounded-full border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100"
                >
                  <option value="catalogue">Catalogue order</option>
                  <option value="low">Price low to high</option>
                  <option value="high">Price high to low</option>
                </select>
              </label>
            </div>
          </Reveal>

          {visible.length === 0 ? (
            <div className="hud-card rounded-3xl px-6 py-16 text-center">
              <p className="font-display text-2xl font-bold">No listing by that name</p>
              <p className="mt-2 text-sm text-zinc-400">Try Dragon West, Kitsune, Galaxy Kit, or clear the search.</p>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
                className="mt-5 rounded-full border border-cyan-300/40 px-4 py-2 text-sm"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {visible.map((product, index) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  currency={currency}
                  rate={rate}
                  admin={admin}
                  index={index}
                  qtyInCart={(id) => cart.find((l) => l.id === id)?.qty ?? 0}
                  onAdd={handleAdd}
                  onDetails={setDetail}
                  onEnquiry={setEnquiryFor}
                  onEdit={() => openAdmin(baseId(product.id))}
                  onStock={(patch) => editProducts(products.map((item) => (item.id === product.id ? { ...item, ...patch } : item)))}
                />
              ))}
            </div>
          )}
        </section>
        )}

        {tab === "home" && (
        <>
        <section className="mx-auto grid max-w-7xl gap-4 px-4 pb-16 sm:px-6 md:grid-cols-3">
          <Info
            n="01"
            title="Pick a single card"
            body="Search by name, or filter fruits, specials, and featured. Price sorts use the INR base, never a converted figure."
          />
          <Info
            n="02"
            title="Read both currencies"
            body="INR is the price. USD is listed INR times the current rate, rounded only on screen. Switching currency does not edit the catalogue."
          />
          <Info
            n="03"
            title="Pay or enquire"
            body="Add to cart and pay by scanning the UPI QR, or use Order Enquiry to send a question instead."
          />
        </section>

        <section id="payments" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
          <Reveal className="hud-card overflow-hidden rounded-[2rem] p-6 sm:p-8">
            <div className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:items-center">
              <div>
                <p className="font-desk text-[10px] uppercase tracking-[0.28em] text-cyan-300">Payments</p>
                <h2 className="font-display mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
                  Pay by QR, follow your order
                </h2>
                <p className="mt-3 max-w-lg text-sm leading-relaxed text-zinc-300">
                  Scan the shop&apos;s UPI QR at checkout and send your transaction ID. The shop checks every payment
                  itself, then your order page shows each step until it is delivered.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCartOpen(true)}
                    className="rounded-full btn-primary px-5 py-3 text-sm font-semibold text-white"
                  >
                    Open cart
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrdersOpen(true)}
                    className="btn-ghost rounded-full border border-white/12 px-5 py-3 text-sm text-zinc-200"
                  >
                    My orders
                  </button>
                </div>
              </div>

              <ol className="space-y-2.5">
                {[
                  ["Fill your cart", "Pick physical or permanent fruits, special items, gamepasses and chromatic boxes."],
                  ["Pay by UPI", "Scan the QR, pay the exact total, and send the transaction ID from your app."],
                  ["Payment checked", "The shop matches your payment. Your order page opens as soon as it is confirmed."],
                  ["Delivery", "Permanent fruits arrive in 3-4 hours. Physical items are handed over through a Discord ticket."],
                ].map(([title, body], i) => (
                  <li key={title} className="step-row flex gap-3 rounded-2xl border border-white/8 bg-white/[0.03] p-3.5">
                    <span className="font-desk mt-0.5 text-xs text-cyan-300">{String(i + 1).padStart(2, "0")}</span>
                    <div>
                      <p className="font-display text-base font-bold">{title}</p>
                      <p className="mt-0.5 text-sm leading-relaxed text-zinc-400">{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </Reveal>
        </section>
        </>
        )}
        </div>
      </main>

      <footer className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 text-sm text-zinc-400 sm:px-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl space-y-2">
            <p className="font-display text-lg font-bold text-white">BLOXXY SHOP</p>
            <p>
              Fan-run shop. Not affiliated with Roblox or the Blox Fruits developers. Fruit and item icons are in-game
              artwork used to identify each listing and remain the property of their owners. You are responsible for
              holding the rights and approvals needed to sell what you list.
            </p>
            <p>
              Payments by UPI QR, checked by the shop. Rate {rate.live ? "live" : "fallback"} · {rate.asOf}. Original INR prices
              are preserved on every seed listing.
            </p>
            <div className="flex flex-wrap gap-3 text-xs">
              <button type="button" onClick={() => setOrdersOpen(true)} className="text-cyan-300 underline">
                My orders
              </button>
            </div>
          </div>
          {admin && (
            <button type="button" onClick={handleLockAdmin} className="text-left text-xs text-zinc-500 underline">
              Lock admin desk
            </button>
          )}
        </div>
      </footer>

      {detailLive && (
        <DetailModal
          product={detailLive}
          rate={rate}
          currency={currency}
          onClose={() => setDetail(null)}
          onEnquiry={() => {
            setEnquiryFor(detailLive);
            setDetail(null);
          }}
        />
      )}
      {enquiryLive && (
        <EnquiryModal
          key={enquiryLive.id}
          product={enquiryLive}
          rate={rate}
          deskEmail={deskEmail}
          onClose={() => setEnquiryFor(null)}
          onSubmit={async (enquiry) => {
            const stored = await sendEnquiry(mode, enquiry);
            if (mode !== "server") setEnquiries((current) => [...current, stored]);
            setToast(`${stored.id} sent.`);
            return stored;
          }}
        />
      )}
      <CartDrawer
        open={cartOpen}
        lines={cart}
        products={products}
        currency={currency}
        rate={rate}
        onClose={() => setCartOpen(false)}
        onChange={setCart}
        onBrowse={() => goTo("items")}
        onCheckout={() => {
          setCartOpen(false);
          if (mode === "server") void loadShop();
          setCheckoutOpen(true);
        }}
      />

      {checkoutOpen && (
        <Checkout
          lines={cart}
          products={products}
          currency={currency}
          rate={rate}
          mode={mode}
          settings={settings}
          account={auth.user}
          onClose={() => setCheckoutOpen(false)}
          onPlaced={(order) => {
            setCart([]);
            setCheckoutOpen(false);
            const next = loadOrders();
            ordersRef.current = next;
            setOrders(next);
            setOrderId(order.id);
          }}
        />
      )}

      {ordersOpen && (
        <OrdersPanel
          orders={orders}
          onView={(id) => {
            setOrdersOpen(false);
            setOrderId(id);
          }}
          onClose={() => setOrdersOpen(false)}
          onBrowse={() => {
            setOrdersOpen(false);
            goTo("items");
          }}
        />
      )}

      {openOrder && (
        <OrderScreen
          key={openOrder.id}
          order={openOrder}
          mode={mode}
          settings={settings}
          onChanged={checkOrders}
          onClose={() => setOrderId(null)}
          onAll={() => {
            setOrderId(null);
            setOrdersOpen(true);
          }}
        />
      )}

      {/* The latest unfinished order is always one tap away. */}
      {activeOrder && !openOrder && !ordersOpen && !checkoutOpen && !cartOpen && !deskOpen && (
        <button
          type="button"
          onClick={() => setOrderId(activeOrder.id)}
          className="panel-in fixed bottom-4 left-4 z-30 flex items-center gap-3 rounded-2xl border border-cyan-300/40 bg-[#120e1f] px-4 py-3 text-left text-sm shadow-2xl hover:border-cyan-200"
        >
          <span className="font-semibold">View order</span>
          <span className="text-zinc-300">{STATUS_META[activeOrder.status].label}</span>
        </button>
      )}

      {authOpen && (
        <AuthModal
          initialTab={authOpen}
          mode={mode}
          onClose={() => setAuthOpen(null)}
          onAuthed={(next, kind) => {
            setAuth(next);
            setAuthOpen(null);
            const firstName = next.user?.name.split(" ")[0] ?? "";
            setToast(kind === "signup" ? `Email verified. Welcome, ${firstName}.` : `Welcome back, ${firstName}.`);
          }}
        />
      )}

      {keyPromptOpen && auth.user?.isAdmin && !admin && (
        <AdminKeyPrompt
          user={auth.user}
          mode={mode}
          onClose={() => setKeyPromptOpen(false)}
          onUnlocked={(next) => {
            setAuth(next);
            setKeyPromptOpen(false);
            setDeskOpen(true);
            setToast("Admin desk unlocked.");
          }}
        />
      )}
      {deskOpen && admin && (
        <AdminDesk
          products={products}
          enquiries={enquiries}
          rate={rate}
          deskEmail={deskEmail}
          focusId={focusId}
          onDeskEmail={setDeskEmail}
          onProducts={editProducts}
          mode={mode}
          settings={settings}
          onSettings={setSettings}
          onOrdersChanged={checkOrdersQuietly}
          onEnquiries={changeEnquiries}
          onClose={() => setDeskOpen(false)}
          onToast={setToast}
        />
      )}
      {toast && (
        <div
          key={toast}
          role="status"
          className="toast-in pointer-events-none fixed left-1/2 top-3 z-[60] w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-full border border-cyan-300/40 bg-black/80 px-4 py-2.5 text-center text-sm text-cyan-50 shadow-[0_18px_44px_-18px_rgba(94,242,255,0.6)] backdrop-blur-md sm:bottom-5 sm:top-auto"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="stat-tile rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3">
      <dt className="font-desk text-[10px] uppercase tracking-[0.18em] text-zinc-500">{k}</dt>
      <dd className="price-num mt-1 font-display text-lg font-bold text-white">{v}</dd>
    </div>
  );
}

function Info({ n, title, body }: { n: string; title: string; body: string }) {
  const { ref, inView } = useReveal<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className={`lift-host reveal ${inView ? "is-in" : ""}`}
      style={{ "--d": `${(Number(n) - 1) * 120}ms` } as CSSProperties}
    >
      <article onMouseMove={trackPointer} className="hud-card card-lift h-full overflow-hidden rounded-3xl p-5">
        <p className="font-desk text-xs text-cyan-300">{n}</p>
        <h3 className="font-display mt-2 text-xl font-bold">{title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">{body}</p>
      </article>
    </div>
  );
}

