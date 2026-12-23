import { lazy, Suspense, useEffect } from 'react'
import { HashRouter, Route, Routes, useLocation } from 'react-router'
import { AppStateProvider } from './state/AppState'
import { Shell } from './components/Shell'
import { PageTitle, Spinner } from './components/bits'
import Home from './pages/Home'
import BasketPage from './pages/Basket'
import Me from './pages/Me'

// Heavy screens load on demand: the chart library and the map library are big.
const ProductPage = lazy(() => import('./pages/Product'))
const OffersPage = lazy(() => import('./pages/Offers'))
const SharedListPage = lazy(() => import('./pages/SharedList'))
const MapPage = lazy(() => import('./pages/MapPage'))

const TITLES: Record<string, string> = { '/': 'Traži', '/kosarica': 'Košarica', '/karta': 'Karta', '/akcije': 'Akcije', '/ja': 'Moji podaci' }

function DocumentTitle() {
  const { pathname } = useLocation()
  useEffect(() => {
    const t = TITLES[pathname] ?? (pathname.startsWith('/proizvod/') ? 'Proizvod' : pathname.startsWith('/popis/') ? 'Podijeljeni popis' : null)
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
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </Shell>
      </AppStateProvider>
    </HashRouter>
  )
}
