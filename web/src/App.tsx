import { lazy, Suspense, useEffect } from 'react'
import { HashRouter, Route, Routes, useLocation } from 'react-router'
import { AppStateProvider } from './state/AppState'
import { AlertSync } from './components/PriceAlerts'
import { Shell } from './components/Shell'
import { PageTitle, Spinner } from './components/bits'
import Home from './pages/Home'
import BasketPage from './pages/Basket'
import Me from './pages/Me'

// Heavy screens load on demand: the chart library and the map library are big.
const ProductPage = lazy(() => import('./pages/Product'))
const OffersPage = lazy(() => import('./pages/Offers'))
const SharedListPage = lazy(() => import('./pages/SharedList'))
const CategoryPage = lazy(() => import('./pages/Category'))
const FollowedPage = lazy(() => import('./pages/Followed'))
const MyShopsPage = lazy(() => import('./pages/MyShops'))
const InShopPage = lazy(() => import('./pages/InShop'))
const CardsPage = lazy(() => import('./pages/Cards'))
const SpendingPage = lazy(() => import('./pages/Spending'))
const RecipesPage = lazy(() => import('./pages/Recipes'))
const RecipePage = lazy(() => import('./pages/Recipe'))
const WeekPlanPage = lazy(() => import('./pages/WeekPlan'))
const DifferencesPage = lazy(() => import('./pages/Differences'))
const InflationPage = lazy(() => import('./pages/Inflation'))
const ReceiptPage = lazy(() => import('./pages/Receipt'))
const ComingPage = lazy(() => import('./pages/Coming'))
const LeafletsPage = lazy(() => import('./pages/Leaflets'))
const LeafletPage = lazy(() => import('./pages/Leaflet'))
const TrendsPage = lazy(() => import('./pages/Trends'))
const MapPage = lazy(() => import('./pages/MapPage'))

const TITLES: Record<string, string> = { '/': 'Traži', '/kosarica': 'Košarica', '/karta': 'Karta', '/akcije': 'Akcije', '/ja': 'Moje', '/pracenje': 'Praćeni proizvodi', '/moje-trgovine': 'Moje trgovine', '/kartice': 'Kartice vjernosti', '/potrosnja': 'Potrošnja', '/u-trgovini': 'U trgovini', '/recepti': 'Recepti', '/tjedni-plan': 'Tjedni plan', '/letci': 'Letci i gorivo', '/kretanje-cijena': 'Kretanje cijena', '/razlike': 'Razlike unutar lanca', '/uskoro': 'Akcije koje dolaze', '/racun': 'Račun', '/inflacija': 'Cijene kroz godine' }

function DocumentTitle() {
  const { pathname } = useLocation()
  useEffect(() => {
    const t = TITLES[pathname] ?? (pathname.startsWith('/proizvod/') ? 'Proizvod' : pathname.startsWith('/popis/') ? 'Podijeljeni popis' : pathname.startsWith('/odjel/') ? 'Odjel' : pathname.startsWith('/recepti/') ? 'Recept' : null)
    document.title = t ? `${t} – Cijene` : 'Cijene'
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function NotFound() {
  return (
    <div>
      <PageTitle>Ova stranica ne postoji</PageTitle>
      <a href="#/" className="mt-3 inline-block min-h-11 font-semibold text-sea underline underline-offset-4">
        Na početnu
      </a>
    </div>
  )
}

// HashRouter: works from any static host and inside the Capacitor wrapper without server rewrites.
export default function App() {
  return (
    <HashRouter>
      <AppStateProvider>
        <DocumentTitle />
        <AlertSync />
        <Shell>
          <Suspense fallback={<Spinner label="Učitavam…" />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/proizvod/:key" element={<ProductPage />} />
              <Route path="/kosarica" element={<BasketPage />} />
              <Route path="/akcije" element={<OffersPage />} />
              <Route path="/popis/:popis" element={<SharedListPage />} />
              <Route path="/karta" element={<MapPage />} />
              <Route path="/ja" element={<Me />} />
              <Route path="/odjel/:code" element={<CategoryPage />} />
              <Route path="/pracenje" element={<FollowedPage />} />
              <Route path="/moje-trgovine" element={<MyShopsPage />} />
              <Route path="/u-trgovini" element={<InShopPage />} />
              <Route path="/kartice" element={<CardsPage />} />
              <Route path="/potrosnja" element={<SpendingPage />} />
              <Route path="/recepti" element={<RecipesPage />} />
              <Route path="/recepti/:id" element={<RecipePage />} />
              <Route path="/tjedni-plan" element={<WeekPlanPage />} />
              <Route path="/inflacija" element={<InflationPage />} />
              <Route path="/racun" element={<ReceiptPage />} />
              <Route path="/uskoro" element={<ComingPage />} />
              <Route path="/razlike" element={<DifferencesPage />} />
              <Route path="/letci" element={<LeafletsPage />} />
              <Route path="/letci/:chain/:nr" element={<LeafletPage />} />
              <Route path="/kretanje-cijena" element={<TrendsPage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </Shell>
      </AppStateProvider>
    </HashRouter>
  )
}
