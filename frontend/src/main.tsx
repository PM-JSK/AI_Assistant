import {createRoot} from 'react-dom/client'
import {BrowserRouter} from 'react-router'
import App from './App'
import V2Page from './pages/V2Page'
import {useLocation, Navigate} from 'react-router'
import './style.css'
function Entry(){
 const {pathname,hash}=useLocation();
 const mode=import.meta.env.VITE_RUNTIME_MODE || 'simulation';
 if(pathname==='/legacy'||pathname.startsWith('/legacy/')||(pathname==='/'&&/^#(?:login|task|knowledge|skills|experts|scheduled|employee|agent)(?:\/|$)/.test(hash)))return <App/>;
 if(mode!=='simulation')return <p role="alert">VITE_RUNTIME_MODE 无效，请配置 simulation。</p>;
 return pathname.startsWith('/v2')?<V2Page/>:<Navigate to="/v2" replace/>;
}
createRoot(document.getElementById('root')!).render(<BrowserRouter><Entry/></BrowserRouter>)
