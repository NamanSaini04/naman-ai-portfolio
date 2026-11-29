import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import PortfolioChat from './components/PortfolioChat.jsx'
import { CvSelectionProvider } from './components/CvSelection.jsx'

createRoot(document.getElementById('root')).render(<StrictMode><CvSelectionProvider><App /><PortfolioChat /></CvSelectionProvider></StrictMode>)
