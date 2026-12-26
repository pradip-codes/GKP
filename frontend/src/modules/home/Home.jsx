import React, { useState, useEffect } from 'react';
import { useTranslation } from "react-i18next";
import { useNavigate, useLocation } from "react-router-dom";
import { useTheme } from "../../contexts/ThemeContext";
import { useActiveBanks } from "../../contexts/BanksContext";
import { useSearchStore } from "../../app/store/searchStore";
import { getApiV1Url } from "../../config/api";
import api from "../../services/api";
import SEO from "../../components/SEO";
import {
  FaMobileAlt, FaBolt, FaMoneyBillWave, FaChevronRight, FaChevronLeft,
  FaRegCreditCard, FaLaptopHouse, FaUniversity, FaBuilding, FaCar,
  FaGraduationCap, FaHeartbeat, FaShieldAlt, FaUmbrella, FaFacebook,
  FaTwitter, FaInstagram, FaEnvelope, FaPhoneAlt, FaArrowLeft, FaHome,
  FaChartLine, FaFileInvoiceDollar, FaCalculator, FaUsers, FaMoneyCheckAlt,
  FaStar, FaGooglePlay, FaApple, FaLinkedin, FaYoutube, FaFileAlt,
  FaBuilding as FaBuildingAlt, FaReceipt, FaBriefcase, FaHandsHelping, FaIdCard,
  FaPlane, FaTrain, FaBus, FaHotel, FaTimes, FaWhatsapp, FaSearch, FaCheckCircle
} from "react-icons/fa";

const DYNAMIC_ICON_MAP = {
  FaMobileAlt, FaBolt, FaMoneyBillWave, FaChevronRight, FaChevronLeft,
  FaRegCreditCard, FaLaptopHouse, FaUniversity, FaBuilding, FaCar,
  FaGraduationCap, FaHeartbeat, FaShieldAlt, FaUmbrella, FaFacebook,
  FaTwitter, FaInstagram, FaEnvelope, FaPhoneAlt, FaArrowLeft, FaHome,
  FaChartLine, FaFileInvoiceDollar, FaCalculator, FaUsers, FaMoneyCheckAlt,
  FaStar, FaGooglePlay, FaApple, FaLinkedin, FaYoutube, FaFileAlt,
  FaReceipt, FaBriefcase, FaHandsHelping, FaIdCard,
  FaPlane, FaTrain, FaBus, FaHotel, FaTimes, FaWhatsapp, FaSearch, FaCheckCircle
};

const CardApplyVerificationModal = React.lazy(() => import("./components/CreditCards/CardApplyVerificationModal"));
import { loansData } from "./components/Loans/index";
import { resolveAndApply } from "../../services/applicationResolver";

import { insuranceData } from "./components/Insurance/index";
import { servicesData } from "./components/Services/index";
import { banksList, trustBanks } from "./components/banks/banksData";
import { moneyTransfer } from "./components/MoneyTransfer/index";
import { attractiveCategories } from "./components/AttractiveSections/index";
import { popularCards } from "./components/PopularCards/index";
import { travelTransitData } from "./components/TravelTransit/index";
import CategoryCardItem from "./components/CategoryCardItem";
import { HeroBannerCarousel } from "./components/HomePageSections";
import FaqAccordion from "../../components/FaqAccordion";
const PersonalLoanPage = React.lazy(() => import("./components/Loans/PersonalLoanPage"));
import LazyRenderOnScroll from "../../components/LazyRenderOnScroll";
import "./Home.css";

// Import banner images
import ltfBanner from './components/banner/lifetimefree card.webp';
import loanBanner from './components/banner/loan.webp';
import insuranceBanner from './components/banner/insurance.webp';
import emiBanner from './components/banner/smart emi.webp';
import emiNewBanner from './components/banner/emi.webp';
import hdfcBanner from './components/banner/hdfc pixel card.webp';
import offerBanner from './components/banner/offerbanner.webp';

// Import bank card images
import axisCardImg from './components/CreditCards/image/AXIS/AXIS.webp';
import sbiCardImg from './components/CreditCards/image/SBI/SBI.webp';
import iciciCardImg from './components/CreditCards/image/icici/ICICI.webp';
import kotakCardImg from './components/CreditCards/image/kotak/KOTAK.webp';
import yesBankCardImg from './components/CreditCards/image/yes/yes bank.webp';

// Import attractive section card images
import personalLoanImg from './components/AttractiveSections/personal-loan.webp';
import ltfImg from './components/AttractiveSections/lifetimefree.webp';
import cibilImg from './components/AttractiveSections/cibilbased.webp';
import hdfcCcLoanImg from './components/AttractiveSections/loan on credit card.webp';
import smartEmiImg from './components/AttractiveSections/smart emi.webp';
import securedImg from './components/AttractiveSections/fd backed.webp';
import upiImg from './components/AttractiveSections/upi.webp';

// Import money transfer images
import toMobileImg from './components/MoneyTransfer/tomobile.webp';
import rechargeImg from './components/MoneyTransfer/recharge.webp';
import electricityImg from './components/MoneyTransfer/electricitybill.webp';
import loanRepayImg from './components/MoneyTransfer/loan.webp';
import fastagImg from './components/MoneyTransfer/fastag.webp';

// Import travel transit images
import flightImg from './components/TravelTransit/flight.webp';
import trainImg from './components/TravelTransit/train.webp';
import busImg from './components/TravelTransit/bus.webp';
import hotelImg from './components/TravelTransit/hotel.webp';


// ── Responsive Hook ──────────────────────────────────────────────
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  );
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  return isMobile;
}

// ── Responsive Grid Component ──────────────────────────────────────
function ResponsiveGrid({ items, C, onSeeMore, onItemClick }) {
  const isMobile = useIsMobile();
  const showSeeMore = isMobile && items.length > 4;
  const visibleItems = showSeeMore ? items.slice(0, 3) : items;
  const { t } = useTranslation();

  return (
    <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(4, 1fr)" : "repeat(auto-fill, minmax(140px, 1fr))", gap: isMobile ? "6px" : "12px", marginTop: "12px" }}>
      {visibleItems.map((item, idx) => (
        <div key={idx} style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          background: C.bgSecondary, padding: isMobile ? "6px 4px" : "10px 8px", borderRadius: isMobile ? "10px" : "14px",
          border: `1px solid ${C.border}`, textAlign: "center", gap: isMobile ? "6px" : "10px",
          cursor: "pointer", transition: "all 0.2s",
          height: item.image ? (isMobile ? "45px" : "60px") : "auto"
        }}
          onClick={() => onItemClick && onItemClick(item)}
          onMouseEnter={(e) => e.currentTarget.style.borderColor = C.teal}
          onMouseLeave={(e) => e.currentTarget.style.borderColor = C.border}
        >
          {item.image ? (
            <img 
              src={item.image} 
              alt={t('banks.' + item.id, item.label)} 
              style={{ 
                maxWidth: "85%", 
                maxHeight: "85%", 
                objectFit: "contain",
                filter: C.text === '#fff' ? 'brightness(1.2)' : 'none'
              }} 
            />
          ) : (
            <>
              {item.icon && <div style={{ color: C.teal, fontSize: isMobile ? "18px" : "22px" }}>{item.icon}</div>}
              <div style={{ fontSize: isMobile ? "10px" : "13px", fontWeight: 700, color: C.text, lineHeight: 1.2 }}>{t('banks.' + item.id, item.label)}</div>
            </>
          )}
        </div>
      ))}

      {showSeeMore && (
        <div
          onClick={onSeeMore}
          style={{
            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
            background: `${C.teal}10`, padding: isMobile ? "8px 4px" : "12px 8px", borderRadius: isMobile ? "10px" : "14px",
            border: `1px dashed ${C.teal}`, textAlign: "center", gap: isMobile ? "6px" : "10px",
            cursor: "pointer", color: C.teal
          }}
        >
          <div style={{ fontSize: isMobile ? "18px" : "22px" }}><FaChevronRight /></div>
          <div style={{ fontSize: isMobile ? "10px" : "13px", fontWeight: 800 }}>{t('home.seeMore', 'See More')}</div>
        </div>
      )}
    </div>
  );
}


// ── Section Component ──────────────────────────────────────────────
function Section({ title, viewAllLabel, onViewAll, C, children }) {
  const isMobile = useIsMobile();
  return (
    <div style={{ marginBottom: isMobile ? "20px" : "24px" }}>
      <div style={{
        display: "flex", justifyContent: "space-between", alignItems: "center",
        marginBottom: "16px"
      }}>
        <h2 style={{ fontSize: "20px", fontWeight: 800, color: C.text, margin: 0, letterSpacing: "-0.5px" }}>{title}</h2>
        {onViewAll && (
          <span
            onClick={onViewAll}
            style={{ fontSize: "13px", fontWeight: 800, color: C.teal, cursor: "pointer" }}
          >
            {viewAllLabel || "View All"} →
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

// Helper to strictly identify genuine Credit Card issuing banks and exclude NBFC / Loan providers
const NON_CREDIT_CARD_BANK_CODES = [
  'bajaj', 'bajaj_finance',
  'finable', 'finnable',
  'kreditbee',
  'loc_eoc', 'loc/eoc', 'loc-eoc', 'loc',
  'punawalla', 'poonawalla',
  'ramfincorp', 'ram_fincorp',
  'tatacapital', 'tata_capital',
  'unity', 'unity_bank'
];

export const isCreditCardBank = (b) => {
  if (!b) return false;
  const code = String(b.short_code || b.slug || b.id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const name = String(b.bank_name || b.name || b.label || '').toLowerCase();
  
  if (NON_CREDIT_CARD_BANK_CODES.some(excluded => code === excluded.replace(/[^a-z0-9]/g, '') || code.includes(excluded.replace(/[^a-z0-9]/g, '')))) return false;
  if (/bajaj|finable|finnable|kreditbee|loc[\s/_]*eoc|punawalla|poonawalla|ram\s*fin|tata\s*capital|unity/i.test(name)) return false;
  if (/fincorp|finance/i.test(name) && !/small finance/i.test(name)) return false;
  
  return true;
};

// Helper to map UI labels/IDs to backend product categories
const mapToCategoryKey = (item) => {
  const label = item.label || "";
  const id = item.id || "";
  const clean = (label || id).toLowerCase();
  
  if (clean.includes("personal loan") || clean === "personal-loan") return "personal_loan";
  if (clean.includes("home loan") || clean === "home-loan") return "home_loan";
  if (clean.includes("business loan") || clean === "business-loan") return "business_loan";
  if (clean.includes("instant loan") || clean === "instant-loan") return "instant_loan";
  if (clean.includes("used car loan") || clean === "used-car-loan") return "used_car_loan";
  if (clean.includes("education loan") || clean === "education-loan") return "education_loan";
  
  if (clean.includes("health insurance") || clean === "health-insurance") return "health_insurance";
  if (clean.includes("life insurance") || clean === "life-insurance") return "life_insurance";
  if (clean.includes("general insurance") || clean === "general-insurance") return "general_insurance";
  
  if (clean.includes("lifetime free cards") || clean === "ltf-cards") return "credit_card";
  if (clean.includes("fd based") || clean.includes("fd backed") || clean === "secured-cards") return "fd_card";
  if (clean.includes("co-brand") || clean === "upi-cards" || clean === "smart-emi") return "co_branded_card";
  
  return null;
};

// Dynamic Products List Component for dynamic category views
function DynamicProductsList({ categoryKey, C, isMobile }) {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    const fetchProducts = async () => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`${getApiV1Url()}/products?category=${categoryKey}`);
        const data = await res.json();
        if (data && data.success) {
          setProducts(data.data);
        } else {
          setError(data.message || "Failed to load products");
        }
      } catch (err) {
        console.error(err);
        setError("Network error loading products.");
      } finally {
        setLoading(false);
      }
    };
    fetchProducts();
  }, [categoryKey]);

  if (loading) {
    return (
      <div style={{ textAlign: "center", padding: "48px", color: C.textLight }}>
        <div style={{ width: "24px", height: "24px", border: `3px solid ${C.teal}`, borderTopColor: "transparent", borderRadius: "50%", margin: "0 auto 8px", animation: "spin 1s linear infinite" }}></div>
        <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
        Loading matching products...
      </div>
    );
  }

  if (error) {
    return <div style={{ color: C.red, padding: "20px", textAlign: "center" }}>{error}</div>;
  }

  if (products.length === 0) {
    return <div style={{ color: C.textLight, padding: "48px", textAlign: "center" }}>No products available under this category currently.</div>;
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(auto-fill, minmax(280px, 1fr))", gap: "16px", marginTop: "16px" }}>
      {products.map((prod) => (
        <div key={prod.id} style={{
          background: C.card,
          borderRadius: "16px",
          border: `1px solid ${C.border}`,
          padding: "20px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          boxShadow: "0 4px 12px rgba(0,0,0,0.02)",
          transition: "all 0.25s ease",
          color: C.text
        }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = C.teal; e.currentTarget.style.transform = "translateY(-2px)"; }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.transform = "none"; }}
        >
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <span style={{ fontSize: "11px", fontWeight: 700, background: `${C.teal}15`, color: C.teal, padding: "3px 8px", borderRadius: "20px", textTransform: "uppercase" }}>
                {prod.category.replace(/_/g, ' ')}
              </span>
              <span style={{ fontSize: "12px", fontWeight: 700, color: C.textLight }}>
                {prod.bank_code || "Partner Bank"}
              </span>
            </div>
            <h4 style={{ margin: "0 0 8px 0", fontSize: "16px", fontWeight: 800 }}>{prod.name}</h4>
            <p style={{ margin: "0 0 16px 0", fontSize: "13px", color: C.textLight, lineHeight: 1.4, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
              {prod.description || "Get instant approval and flexible tenure."}
            </p>
          </div>
          
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", borderTop: `1px solid ${C.border}60`, paddingTop: "12px", marginTop: "8px" }}>
            <button
              onClick={() => navigate(`/product/${prod.id}`)}
              style={{
                background: C.teal,
                color: "#ffffff",
                border: "none",
                padding: "8px 16px",
                borderRadius: "8px",
                fontSize: "12px",
                fontWeight: 800,
                cursor: "pointer",
                boxShadow: `0 4px 10px ${C.teal}25`
              }}
            >
              Apply
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── HDFC Direct Online Portal Apply Link ────────────────────────────
export const HDFC_DIRECT_APPLY_URL = "https://applyonline.hdfc.bank.in/cards/credit-cards?CHANNELSOURCE=ZETA&DSACode=XYOH&LGcode=INN01&LCcode=INN01&LC2=INN01&SMcode=A31964#nbb";

export const isHdfcBankItem = (item) => {
  if (!item) return false;
  if (typeof item === 'string') return item.toLowerCase().includes('hdfc');
  const id = String(item.id || item.short_code || item.slug || item.bankId || item.bank_code || item.dbId || '').toLowerCase();
  const label = String(item.label || item.name || item.bankName || item.bank_name || item.title || '').toLowerCase();
  return id === 'hdfc' || id === 'hdfc-bank' || id.includes('hdfc') || label.includes('hdfc');
};

// ── CategoryPage Component ──────────────────────────────────────────
function CategoryPage({ category, onBack, C, onItemClick, breadcrumbs, dynamicBanks }) {
  const isMobile = useIsMobile();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [selectedDetailCard, setSelectedDetailCard] = useState(null);
  const [compareCard1, setCompareCard1] = useState(null);
  const [compareCard2, setCompareCard2] = useState(null);
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [dbProducts, setDbProducts] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("All");

  // Get all cards for the current bank
  const allBankCards = category.sections ? category.sections.flatMap(s => s.cards) : [];

  // Reset/initialize comparison states when category changes or load defaults
  useEffect(() => {
    if (allBankCards.length > 0) {
      setCompareCard1(allBankCards[0]);
      setCompareCard2(allBankCards[1] || allBankCards[0]);
    } else {
      setCompareCard1(null);
      setCompareCard2(null);
    }
    setSearchQuery("");
    setActiveFilter("All");
  }, [category.id]);

  const getCardCategory = (card) => {
    if (!card) return "Rewards";
    if (card.category) return card.category;
    const name = (card.name || "").toLowerCase();
    const desc = (card.desc || "").toLowerCase();
    
    if (name.includes("cashback") || name.includes("ace") || name.includes("snapdeal") || name.includes("flipkart") || name.includes("millennia") || name.includes("swiggy") || name.includes("moneyback") || desc.includes("cashback")) {
      return "Cashback";
    }
    if (name.includes("travel") || name.includes("vistara") || name.includes("irctc") || name.includes("air india") || name.includes("atlas") || name.includes("eterna") || name.includes("premier") || name.includes("fuel") || name.includes("bpcl") || name.includes("hpcl") || name.includes("octane") || name.includes("energy") || desc.includes("travel") || desc.includes("miles") || desc.includes("flyer") || desc.includes("lounge") || desc.includes("fuel")) {
      return "Travel";
    }
    if (name.includes("biz") || name.includes("business") || name.includes("corporate") || name.includes("enterprise") || desc.includes("business") || desc.includes("corporate")) {
      return "Business";
    }
    return "Rewards";
  };

  const getCardFee = (card) => {
    if (!card) return "";
    const dbProduct = dbProducts.find(p => p.name.toLowerCase().replace(/[^a-z0-9]/g, '') === card.name.toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (dbProduct && dbProduct.annual_fee) {
      return `Annual Fee: ${dbProduct.annual_fee}`;
    }
    const isCardLTF = ltfCards.some(lc => lc.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(card.name.toLowerCase().replace(/[^a-z0-9]/g, ''))) ||
                      (card.desc && (card.desc.toLowerCase().includes('lifetime free') || card.desc.toLowerCase().includes('ltf') || card.desc.toLowerCase().includes('no annual fee')));
    return isCardLTF ? "Annual Fee: Zero" : "Annual Fee: ₹499 (Waived on milestone spend)";
  };

  const getCardHighlights = (card) => {
    if (!card) return [];
    if (card.highlights) return card.highlights;
    return card.desc ? card.desc.split(/,|and/i).map(s => s.trim()).filter(Boolean).slice(0, 3) : ["Standard Benefits"];
  };

  const getCardNetwork = (card) => {
    if (!card) return "Visa";
    const name = card.name.toLowerCase();
    if (name.includes("rupay")) return "RuPay";
    if (name.includes("mastercard")) return "Mastercard";
    return "Visa";
  };

  const getCardFallbackIcon = (card) => {
    const cat = getCardCategory(card);
    if (cat === "Travel") return <FaPlane />;
    if (cat === "Cashback") return <FaMoneyBillWave />;
    if (cat === "Business") return <FaBriefcase />;
    return <FaRegCreditCard />;
  };

  const getBankBrandDetails = () => {
    const bid = (category.id || "").toLowerCase();
    if (bid.includes("axis")) {
      return {
        color: "#87123F",
        gradient: "linear-gradient(135deg, #87123F 0%, #5C0D2B 100%)"
      };
    }
    if (bid.includes("sbi")) {
      return {
        color: "#0067B1",
        gradient: "linear-gradient(135deg, #0067B1 0%, #004D80 100%)"
      };
    }
    if (bid.includes("bob")) {
      return {
        color: "#FF6600",
        gradient: "linear-gradient(135deg, #FF6600 0%, #B34700 100%)"
      };
    }
    if (bid.includes("icici")) {
      return {
        color: "#E27D22",
        gradient: "linear-gradient(135deg, #052F5F 0%, #E27D22 100%)"
      };
    }
    if (bid.includes("kotak")) {
      return {
        color: "#EE1C25",
        gradient: "linear-gradient(135deg, #EE1C25 0%, #B3141B 100%)"
      };
    }
    if (bid.includes("yes")) {
      return {
        color: "#004F9F",
        gradient: "linear-gradient(135deg, #004F9F 0%, #002D5C 100%)"
      };
    }
    return {
      color: C.teal,
      gradient: `linear-gradient(135deg, ${C.teal} 0%, #0D9488 100%)`
    };
  };

  const brand = getBankBrandDetails();

  const getBankCardImage = () => {
    const bid = (category.id || "").toLowerCase();
    if (bid.includes("axis")) return axisCardImg;
    if (bid.includes("sbi")) return sbiCardImg;
    if (bid.includes("icici")) return iciciCardImg;
    if (bid.includes("kotak")) return kotakCardImg;
    if (bid.includes("yes")) return yesBankCardImg;
    return null;
  };
  const resolveCardImage = (cardName = "") => {
    const name = (cardName || "").toLowerCase();
    if (name.includes("axis")) return axisCardImg;
    if (name.includes("sbi")) return sbiCardImg;
    if (name.includes("icici")) return iciciCardImg;
    if (name.includes("kotak")) return kotakCardImg;
    if (name.includes("yes")) return yesBankCardImg;
    return getBankCardImage();
  };
  const currentBankCardImage = category.type === "bank-detail" ? getBankCardImage() : null;

  useEffect(() => {
    const fetchDbProducts = async () => {
      try {
        const res = await fetch(`${getApiV1Url()}/products?limit=100`);
        const data = await res.json();
        if (data && data.success) {
          setDbProducts(data.data);
        }
      } catch (err) {
        console.warn("Failed to load products for mapping in Home.jsx:", err);
      }
    };
    fetchDbProducts();
  }, []);

  const renderBreadcrumbs = () => {
    if (!breadcrumbs) return null;
    return (
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", fontSize: "14px", color: "#64748b" }}>
        {breadcrumbs.map((crumb, idx) => {
          const isLast = idx === breadcrumbs.length - 1;
          return (
            <React.Fragment key={idx}>
              {idx > 0 && <span>/</span>}
              {isLast ? (
                <span style={{ color: "#059669", fontWeight: 500 }}>
                  {crumb.label}
                </span>
              ) : crumb.action ? (
                <span 
                  onClick={crumb.action} 
                  style={{ cursor: "pointer" }}
                  onMouseEnter={(e) => e.target.style.textDecoration = "underline"}
                  onMouseLeave={(e) => e.target.style.textDecoration = "none"}
                >
                  {crumb.label}
                </span>
              ) : (
                <span>{crumb.label}</span>
              )}
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  const BackRow = () => (
    <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "20px" }}>
      <div onClick={onBack} style={{ cursor: "pointer", color: C.text }}><FaArrowLeft size={16} /></div>
      {renderBreadcrumbs()}
    </div>
  );

  if (category.id === "credit-cards") {
    return (
      <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Inter', sans-serif", paddingBottom: "80px" }}>
        <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "24px 16px" }}>
          <BackRow />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px", flexWrap: "wrap", gap: "12px" }}>
            <h2 style={{ fontSize: "20px", fontWeight: 800, color: C.text, margin: 0 }}>{t('home.selectPartnerBank', 'Select Partner Bank')}</h2>
            <button
              onClick={() => onItemClick && onItemClick({ id: "ltf-detail-page-trigger" })}
              style={{
                background: C.teal, color: "#fff", border: "none", padding: "8px 16px",
                borderRadius: "10px", fontSize: "13px", fontWeight: 800, cursor: "pointer",
                boxShadow: `0 4px 12px ${C.teal}30`, transition: "opacity 0.2s"
              }}
              onMouseEnter={(e) => e.target.style.opacity = 0.9}
              onMouseLeave={(e) => e.target.style.opacity = 1}
            >
              {t('home.ltfCardsTitle', 'Lifetime Free Credit Cards (LTF)')}
            </button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(auto-fill, minmax(130px, 1fr))", gap: "10px" }}>
            {((dynamicBanks && dynamicBanks.length > 0) ? dynamicBanks : (category.items || [])).map((item, idx) => (
              <div key={idx}
                onClick={() => {
                  if (isHdfcBankItem(item)) {
                    window.location.href = HDFC_DIRECT_APPLY_URL;
                    return;
                  }
                  onItemClick && onItemClick(item);
                }}
                style={{
                  display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                  background: C.bgSecondary, padding: isMobile ? "8px 10px" : "12px 10px", borderRadius: "14px",
                  border: `1px solid ${C.border}`, textAlign: "center", gap: "10px", cursor: "pointer",
                  transition: "all 0.2s",
                  height: item.image ? (isMobile ? "45px" : "60px") : "auto"
                }}
                onMouseEnter={e => e.currentTarget.style.borderColor = C.teal}
                onMouseLeave={e => e.currentTarget.style.borderColor = C.border}
              >
                {item.image ? (
                  <img 
                    src={item.image} 
                    alt={t('banks.' + item.id, item.label)} 
                    style={{ 
                      maxWidth: "85%", 
                      maxHeight: "85%", 
                      objectFit: "contain",
                      filter: C.text === '#fff' ? 'brightness(1.2)' : 'none'
                    }} 
                  />
                ) : (
                  <>
                    {item.icon && <div style={{ color: C.teal, fontSize: "24px" }}>{item.icon}</div>}
                    <div style={{ fontSize: "13px", fontWeight: 700, color: C.text, lineHeight: 1.2 }}>{t('banks.' + item.id, item.label)}</div>
                  </>
                )}
              </div>
            ))}

          </div>
        </div>
      </div>
    );
  }

  if (category.type === "hierarchy") {
    return (
      <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Inter', sans-serif", paddingBottom: "80px" }}>
        <div style={{ maxWidth: "800px", margin: "0 auto", padding: "24px 16px" }}>
          <BackRow />
          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            {category.items.map((sec, sIdx) => (
              <div key={sIdx} style={{ background: C.card, padding: "20px", borderRadius: "18px", border: `1px solid ${C.border}`, boxShadow: "0 4px 12px rgba(0,0,0,0.02)" }}>
                <h3 style={{ margin: "0 0 14px 0", fontSize: "16px", fontWeight: 800, color: C.teal }}>{sec.section}</h3>
                {sec.subcategories && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {sec.subcategories.map((sub, i) => (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: "10px", background: C.bgSecondary, padding: "10px 14px", borderRadius: "10px", border: `1px solid ${C.border}` }}>
                        <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: C.teal }} />
                        <span style={{ fontSize: "13px", fontWeight: 600, color: C.text }}>{sub}</span>
                      </div>
                    ))}
                  </div>
                )}
                {sec.cards && (
                  <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: "10px", marginTop: sec.subcategories ? "14px" : "0" }}>
                    {sec.cards.map((card, cIdx) => (
                      <CategoryCardItem key={cIdx} card={card} C={C} t={t} isMobile={isMobile} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }



  if (category.type === "bank-detail") {
    // Filtered sections logic
    const filteredSections = (category.sections || [])
      .map(sec => {
        const cards = (Array.isArray(sec.cards) ? sec.cards : []).filter(card => {
          const cat = getCardCategory(card);
          const matchesFilter = activeFilter === "All" || cat === activeFilter;
          const matchesSearch = card.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                                (card.desc && card.desc.toLowerCase().includes(searchQuery.toLowerCase()));
          return matchesFilter && matchesSearch;
        });
        return { ...sec, cards };
      })
      .filter(sec => sec.cards.length > 0);

    const filterCategories = ["All", "Cashback", "Travel", "Business", "Rewards"];

    return (
      <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Inter', sans-serif", paddingBottom: isMobile ? "110px" : "40px", color: C.text }}>
        <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "24px 16px" }}>
          <BackRow />

          {/* Premium CSS-based Hero Banner */}
          <div style={{
            background: C.card,
            borderRadius: "24px",
            padding: isMobile ? "20px" : "32px",
            border: `1px solid ${C.border}`,
            boxShadow: "0 4px 20px rgba(0,0,0,0.02)",
            marginBottom: "32px",
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "1.2fr 0.8fr",
            gap: "24px",
            alignItems: "center"
          }}>
            <div>
              <h1 style={{ fontSize: isMobile ? "24px" : "32px", fontWeight: 800, color: C.text, margin: 0 }}>
                {category.title}
              </h1>
            </div>
            
            {/* CSS Credit Card graphics banner */}
            <div style={{
              width: "100%",
              height: "150px",
              background: brand.gradient,
              borderRadius: "16px",
              position: "relative",
              overflow: "hidden",
              boxShadow: "0 10px 25px rgba(0,0,0,0.15)",
              border: "1px solid rgba(255,255,255,0.08)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center"
            }}>
              {currentBankCardImage ? (
                <img 
                  src={currentBankCardImage} 
                  alt="Bank Credit Card" 
                  style={{ 
                    height: "85%", 
                    width: "auto", 
                    objectFit: "contain",
                    borderRadius: "10px",
                    boxShadow: "0 8px 20px rgba(0,0,0,0.2)"
                  }} 
                />
              ) : (
                <>
                  {/* Floating card 1 */}
                  <div style={{
                    width: "150px",
                    height: "90px",
                    background: "linear-gradient(135deg, rgba(255,255,255,0.15) 0%, rgba(255,255,255,0.05) 100%)",
                    borderRadius: "8px",
                    padding: "8px",
                    color: "#fff",
                    boxShadow: "0 10px 20px rgba(0,0,0,0.2)",
                    transform: "rotate(-10deg) translate(-15px, 8px)",
                    position: "absolute",
                    zIndex: 1,
                    border: "1px solid rgba(255,255,255,0.1)"
                  }}>
                    <div style={{ fontSize: "5px", fontWeight: 700, opacity: 0.9 }}>{category.title ? category.title.toUpperCase() : "CREDIT CARD"}</div>
                    <div style={{ fontSize: "7px", fontWeight: 700, margin: "15px 0 8px 0" }}>•••• •••• •••• 9999</div>
                    <div style={{ fontSize: "5px", opacity: 0.7 }}>PLATINUM</div>
                  </div>

                  {/* Floating card 2 */}
                  <div style={{
                    width: "150px",
                    height: "90px",
                    background: "linear-gradient(135deg, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0.08) 100%)",
                    borderRadius: "8px",
                    padding: "8px",
                    color: "#fff",
                    boxShadow: "0 12px 25px rgba(0,0,0,0.25)",
                    transform: "rotate(5deg) translate(15px, -8px)",
                    position: "absolute",
                    zIndex: 2,
                    border: "1px solid rgba(255,255,255,0.1)"
                  }}>
                    <div style={{ fontSize: "5px", fontWeight: 700, opacity: 0.9 }}>{category.title ? category.title.toUpperCase() : "CREDIT CARD"}</div>
                    <div style={{ fontSize: "7px", fontWeight: 700, margin: "15px 0 8px 0" }}>•••• •••• •••• 8888</div>
                    <div style={{ fontSize: "5px", opacity: 0.7 }}>SIGNATURE</div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Filters and Live Search */}
          <div style={{ 
            background: C.card, 
            padding: "16px 20px", 
            borderRadius: "16px", 
            border: `1px solid ${C.border}`, 
            boxShadow: "0 1px 3px rgba(0,0,0,0.02)",
            display: "flex", 
            flexDirection: isMobile ? "column" : "row", 
            justifyContent: "space-between", 
            alignItems: "center", 
            gap: "16px",
            marginBottom: "32px"
          }}>
            {/* Local Search input */}
            <div style={{ position: "relative", width: isMobile ? "100%" : "300px" }}>
              <span style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: C.textLight }}>
                <FaSearch size={14} />
              </span>
              <input 
                type="text" 
                placeholder="Search credit cards..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  width: "100%",
                  padding: "10px 12px 10px 36px",
                  background: C.bgSecondary,
                  border: `1px solid ${C.border}`,
                  borderRadius: "10px",
                  fontSize: "13px",
                  color: C.text,
                  outline: "none",
                  transition: "border-color 0.2s"
                }}
                onFocus={(e) => e.target.style.borderColor = brand.color}
                onBlur={(e) => e.target.style.borderColor = C.border}
              />
              {searchQuery && (
                <span 
                  onClick={() => setSearchQuery("")} 
                  style={{ position: "absolute", right: "12px", top: "50%", transform: "translateY(-50%)", cursor: "pointer", color: C.textLight }}
                >
                  <FaTimes size={12} />
                </span>
              )}
            </div>

            {/* Filter Pills */}
            <div style={{ display: "flex", gap: "8px", overflowX: "auto", width: isMobile ? "100%" : "auto", paddingBottom: isMobile ? "4px" : 0 }}>
              {filterCategories.map((cat, idx) => {
                const isActive = activeFilter === cat;
                return (
                  <button
                    key={idx}
                    onClick={() => setActiveFilter(cat)}
                    style={{
                      background: isActive ? brand.color : C.bgSecondary,
                      color: isActive ? "#fff" : C.text,
                      border: `1px solid ${isActive ? brand.color : C.border}`,
                      padding: "8px 16px",
                      borderRadius: "20px",
                      fontSize: "12px",
                      fontWeight: 700,
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                      whiteSpace: "nowrap"
                    }}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cards & Sidebar Grid */}
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 300px", gap: "24px" }}>
            
            {/* Cards Column */}
            <div>
              {filteredSections.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "28px" }}>
                  {filteredSections.map((sec, sIdx) => (
                    <div key={sIdx}>
                      <h2 style={{
                        fontSize: "18px",
                        fontWeight: 800,
                        color: C.text,
                        margin: "0 0 16px 0",
                        paddingBottom: "8px",
                        borderBottom: `2px solid ${brand.color}`,
                        display: "inline-block"
                      }}>
                        {sec.title}
                      </h2>
                      <div style={{
                        display: "grid",
                        gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
                        gap: "12px"
                      }}>
                        {sec.cards.map((card, cIdx) => (
                          <button
                            key={cIdx}
                            onClick={() => setSelectedDetailCard(card)}
                            style={{
                              background: C.card,
                              color: C.text,
                              border: `1px solid ${C.border}`,
                              padding: "16px",
                              borderRadius: "16px",
                              fontSize: "14px",
                              fontWeight: 600,
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "flex-start",
                              gap: "12px",
                              boxShadow: "0 1px 3px rgba(0,0,0,0.02)",
                              transition: "all 0.2s ease",
                              textAlign: "left",
                              lineHeight: 1.4,
                              minHeight: "64px"
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.borderColor = brand.color;
                              e.currentTarget.style.transform = "translateY(-2px)";
                              e.currentTarget.style.boxShadow = `0 4px 12px ${brand.color}15`;
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.borderColor = C.border;
                              e.currentTarget.style.transform = "none";
                              e.currentTarget.style.boxShadow = "0 1px 3px rgba(0,0,0,0.02)";
                            }}
                          >
                            <span style={{ display: "flex", alignItems: "center", color: brand.color, fontSize: "18px", flexShrink: 0 }}>
                              {(card.card_image_url || card.image_url || card.thumbnail_url || currentBankCardImage) ? (
                                <img 
                                  src={card.card_image_url || card.image_url || card.thumbnail_url || currentBankCardImage} 
                                  alt="Card" 
                                  style={{ width: "36px", height: "24px", objectFit: "contain", borderRadius: "2px" }} 
                                />
                              ) : (
                                getCardFallbackIcon(card)
                              )}
                            </span>
                            <div>
                              <div style={{ fontWeight: 800 }}>{card.name}</div>
                              {card.desc && <div style={{ fontSize: "11px", color: C.textLight, marginTop: "2px", fontWeight: 500 }}>{card.desc}</div>}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: "16px", padding: "40px 20px", textAlign: "center" }}>
                  <p style={{ color: C.textLight, margin: 0 }}>No cards match your search or filter criteria.</p>
                </div>
              )}
            </div>

            {/* Sidebar Column */}
            <div>
              <div style={{
                background: `linear-gradient(135deg, ${brand.color}10 0%, ${brand.color}20 100%)`,
                borderRadius: "20px",
                padding: "24px",
                border: `1px solid ${brand.color}30`,
                display: "flex",
                flexDirection: "column",
                gap: "12px",
                position: "sticky",
                top: "24px"
              }}>
                <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 800, color: C.text }}>
                  Find the perfect card
                </h3>
                <p style={{ margin: 0, fontSize: "13px", color: C.textLight, lineHeight: 1.4 }}>
                  Compare key details, fees, and advantages side-by-side to find the best match for your needs.
                </p>
                <button 
                  onClick={() => setIsCompareOpen(true)}
                  style={{
                    marginTop: "8px",
                    background: brand.color,
                    color: "#fff",
                    padding: "10px 16px",
                    borderRadius: "10px",
                    border: "none",
                    fontSize: "13px",
                    fontWeight: 800,
                    cursor: "pointer",
                    textAlign: "center",
                    transition: "opacity 0.2s"
                  }}
                  onMouseEnter={(e) => e.target.style.opacity = 0.9}
                  onMouseLeave={(e) => e.target.style.opacity = 1}
                >
                  Compare Cards
                </button>
              </div>
            </div>

          </div>
        </div>

        {/* Generic Card Details Modal Overlay */}
        {selectedDetailCard && (
          <div style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.6)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
            backdropFilter: "blur(4px)"
          }}>
            <div style={{
              background: C.card,
              width: "100%",
              maxWidth: "450px",
              borderRadius: "24px",
              border: `1px solid ${C.border}`,
              padding: "24px",
              position: "relative",
              boxShadow: "0 20px 40px rgba(0,0,0,0.3)",
              color: C.text
            }}>
              {/* Close button */}
              <span 
                onClick={() => setSelectedDetailCard(null)}
                style={{ position: "absolute", right: "20px", top: "20px", cursor: "pointer", color: C.textLight, zIndex: 20 }}
              >
                <FaTimes size={18} />
              </span>

              {/* Card Mockup Graphic */}
              {(() => {
                const cardImg = selectedDetailCard?.card_image_url || selectedDetailCard?.image_url || selectedDetailCard?.thumbnail_url || resolveCardImage(selectedDetailCard.name) || currentBankCardImage;
                const getBankLogoText = () => {
                  const bid = (category.id || "").toLowerCase();
                  if (bid.includes("sbi")) return "SBI CARD";
                  if (bid.includes("axis")) return "AXIS BANK";
                  if (bid.includes("bob")) return "BANK OF BARODA";
                  return category.title ? category.title.toUpperCase() : "BANK CARD";
                };

                const getCardGradient = (name) => {
                  const n = name.toLowerCase();
                  if (n.includes('neo')) return 'linear-gradient(135deg, #87123F 0%, #5C0D2B 100%)';
                  if (n.includes('zone')) return 'linear-gradient(135deg, #047857 0%, #0D5CAB 100%)';
                  if (n.includes('flipkart')) return 'linear-gradient(135deg, #0D5CAB 0%, #87123F 100%)';
                  if (n.includes('atlas')) return 'linear-gradient(135deg, #111 0%, #444 100%)';
                  if (n.includes('eterna')) return 'linear-gradient(135deg, #FF6600 0%, #B34700 100%)';
                  if (n.includes('premier')) return 'linear-gradient(135deg, #00A0E9 0%, #0067B1 100%)';
                  if (n.includes('click') || n.includes('save')) return 'linear-gradient(135deg, #0067B1 0%, #004D80 100%)';
                  if (n.includes('octane')) return 'linear-gradient(135deg, #107C41 0%, #0B5A2F 100%)';
                  return 'linear-gradient(135deg, #1e3c72 0%, #2a5298 100%)';
                };

                if (cardImg) {
                  return (
                    <div style={{
                      height: "160px",
                      borderRadius: "20px",
                      marginBottom: "20px",
                      boxShadow: "0 8px 25px rgba(0,0,0,0.12)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: "none",
                      overflow: "hidden"
                    }}>
                      <img 
                        src={cardImg} 
                        alt={selectedDetailCard.name} 
                        style={{ 
                          height: "100%", 
                          width: "auto", 
                          objectFit: "contain",
                          borderRadius: "12px"
                        }} 
                      />
                    </div>
                  );
                }

                return (
                  <div style={{
                    background: getCardGradient(selectedDetailCard.name),
                    height: "150px",
                    borderRadius: "20px",
                    padding: "24px",
                    color: "#fff",
                    marginBottom: "20px",
                    boxShadow: "0 8px 20px rgba(0,0,0,0.15)",
                    position: "relative",
                    overflow: "hidden"
                  }}>
                    <div style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "1px", opacity: 0.9 }}>{getBankLogoText()}</div>
                    <div style={{ fontSize: "20px", fontWeight: 800, margin: "20px 0 10px 0" }}>{selectedDetailCard.name}</div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "11px", opacity: 0.8 }}>
                      <span>{getCardNetwork(selectedDetailCard)}</span>
                      <span>•••• •••• •••• 8888</span>
                    </div>
                  </div>
                );
              })()}

              {/* Card Info Details */}
              <h3 style={{ margin: "0 0 8px 0", fontSize: "16px", fontWeight: 800, color: C.text }}>
                {selectedDetailCard.name}
              </h3>
              <p style={{ margin: "0 0 16px 0", fontSize: "13px", color: C.textLight, lineHeight: 1.4 }}>
                {selectedDetailCard.desc}
              </p>

              {/* Highlights */}
              {(() => {
                const highlights = getCardHighlights(selectedDetailCard);
                return (
                  <div style={{ marginBottom: "16px" }}>
                    <h4 style={{ margin: "0 0 8px 0", fontSize: "12px", fontWeight: 800, textTransform: "uppercase", color: C.textLight, letterSpacing: "0.5px" }}>Key Features</h4>
                    <ul style={{ margin: 0, paddingLeft: "20px", fontSize: "12px", color: C.text, display: "flex", flexDirection: "column", gap: "6px" }}>
                      {highlights.map((hl, i) => (
                        <li key={i}>{hl}</li>
                      ))}
                    </ul>
                  </div>
                );
              })()}



              {/* Actions */}
              {(() => {
                const dbProduct = dbProducts.find(p => p.name.toLowerCase().replace(/[^a-z0-9]/g, '') === selectedDetailCard.name.toLowerCase().replace(/[^a-z0-9]/g, ''));
                let showBanner = false;
                let bannerText = "";
                
                if (dbProduct && dbProduct.time_period) {
                  showBanner = true;
                  bannerText = dbProduct.time_period;
                } else {
                  const isCardLTF = ltfCards.some(lc => lc.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(selectedDetailCard.name.toLowerCase().replace(/[^a-z0-9]/g, ''))) ||
                                    (selectedDetailCard.desc && (selectedDetailCard.desc.toLowerCase().includes('lifetime free') || selectedDetailCard.desc.toLowerCase().includes('ltf') || selectedDetailCard.desc.toLowerCase().includes('no annual fee')));
                  if (isCardLTF) {
                    showBanner = true;
                    bannerText = "Offer till 30 June";
                  }
                }
                
                return showBanner && (
                  <div style={{
                    background: "#FEF3C7",
                    border: "1px solid #F59E0B",
                    color: "#D97706",
                    padding: "8px 12px",
                    borderRadius: "8px",
                    fontSize: "12px",
                    fontWeight: 700,
                    textAlign: "center",
                    marginBottom: "12px"
                  }}>
                    {bannerText}
                  </div>
                );
              })()}

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button 
                  onClick={() => {
                    setCompareCard1(selectedDetailCard);
                    const otherCard = allBankCards.find(c => c.name !== selectedDetailCard.name) || selectedDetailCard;
                    setCompareCard2(otherCard);
                    setIsCompareOpen(true);
                    setSelectedDetailCard(null);
                  }}
                  style={{
                    flex: "1 1 auto",
                    background: "none",
                    border: `1px solid ${brand.color}`,
                    color: brand.color,
                    padding: "10px",
                    borderRadius: "10px",
                    fontSize: "12px",
                    fontWeight: 800,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "4px"
                  }}
                >
                  Compare
                </button>
                <button 
                  onClick={() => {
                    const idToUse = selectedDetailCard.id || selectedDetailCard.name.toLowerCase().replace(/[^a-z0-9]/g, '');
                    setSelectedDetailCard(null);
                    navigate(`/card-benefits/${idToUse}`);
                  }}
                  style={{
                    flex: "1 1 auto",
                    background: "none",
                    border: `1px solid ${brand.color}`,
                    color: brand.color,
                    padding: "10px",
                    borderRadius: "10px",
                    fontSize: "12px",
                    fontWeight: 800,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "4px"
                  }}
                >
                  Benefits
                </button>
                <button 
                  onClick={() => {
                    const bankId = (category.id || "").replace("bank-", "");
                    if (onItemClick) {
                      onItemClick({ 
                        id: `apply-${selectedDetailCard.name.toLowerCase().replace(/\s+/g, "-")}`, 
                        label: selectedDetailCard.name,
                        isApplyAction: true,
                        bankId,
                        bankName: category.title || "Partner Bank",
                        product: selectedDetailCard
                      });
                    }
                    setSelectedDetailCard(null);
                  }}
                  style={{
                    flex: "2 1 auto",
                    background: brand.color,
                    color: "#ffffff",
                    border: "none",
                    padding: "10px",
                    borderRadius: "10px",
                    fontSize: "12px",
                    fontWeight: 800,
                    cursor: "pointer",
                    textAlign: "center"
                  }}
                >
                  {t('popularCardsList.applyNow', 'Apply Now')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Generic Bank Card Compare Modal */}
        {isCompareOpen && compareCard1 && compareCard2 && (
          <div style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.6)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
            backdropFilter: "blur(4px)"
          }}>
            <div style={{
              background: C.card,
              width: "100%",
              maxWidth: "600px",
              borderRadius: "24px",
              border: `1px solid ${C.border}`,
              padding: "24px",
              position: "relative",
              boxShadow: "0 20px 40px rgba(0,0,0,0.3)",
              color: C.text
            }}>
              {/* Close button */}
              <span 
                onClick={() => setIsCompareOpen(false)}
                style={{ position: "absolute", right: "20px", top: "20px", cursor: "pointer", color: C.textLight }}
              >
                <FaTimes size={18} />
              </span>

              <h3 style={{ margin: "0 0 16px 0", fontSize: "18px", fontWeight: 900 }}>Compare {category.title}</h3>
              
              {/* Selector Dropdowns */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginBottom: "20px" }}>
                <div>
                  <label style={{ fontSize: "11px", color: C.textLight, display: "block", marginBottom: "4px", fontWeight: 700 }}>Card 1</label>
                  <select 
                    value={compareCard1.name} 
                    onChange={(e) => setCompareCard1(allBankCards.find(c => c.name === e.target.value))}
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      background: C.bgSecondary,
                      border: `1px solid ${C.border}`,
                      color: C.text,
                      borderRadius: "8px",
                      fontSize: "12px",
                      fontWeight: 700,
                      outline: "none"
                    }}
                  >
                    {allBankCards.map((c, idx) => (
                      <option key={idx} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
                
                <div>
                  <label style={{ fontSize: "11px", color: C.textLight, display: "block", marginBottom: "4px", fontWeight: 700 }}>Card 2</label>
                  <select 
                    value={compareCard2.name} 
                    onChange={(e) => setCompareCard2(allBankCards.find(c => c.name === e.target.value))}
                    style={{
                      width: "100%",
                      padding: "8px 10px",
                      background: C.bgSecondary,
                      border: `1px solid ${C.border}`,
                      color: C.text,
                      borderRadius: "8px",
                      fontSize: "12px",
                      fontWeight: 700,
                      outline: "none"
                    }}
                  >
                    {allBankCards.map((c, idx) => (
                      <option key={idx} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Comparison Grid Table */}
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", border: `1px solid ${C.border}`, borderRadius: "12px", overflow: "hidden", background: C.bgSecondary }}>
                {[
                  { label: "Category", val1: getCardCategory(compareCard1), val2: getCardCategory(compareCard2) },
                  { label: "Key Spend Benefit", val1: getCardHighlights(compareCard1)[0], val2: getCardHighlights(compareCard2)[0] },
                  { label: "Primary Advantage", val1: compareCard1.desc || "Standard benefits", val2: compareCard2.desc || "Standard benefits" },
                  { label: "Payment network", val1: getCardNetwork(compareCard1), val2: getCardNetwork(compareCard2) }
                ].map((row, idx) => (
                  <div key={idx} style={{ 
                    display: "grid", 
                    gridTemplateColumns: "1.2fr 1fr 1fr", 
                    borderBottom: idx === 4 ? "none" : `1px solid ${C.border}`,
                    fontSize: "11px",
                    lineHeight: 1.4
                  }}>
                    <div style={{ padding: "10px", fontWeight: 800, background: C.card, borderRight: `1px solid ${C.border}` }}>{row.label}</div>
                    <div style={{ padding: "10px", borderRight: `1px solid ${C.border}`, color: C.text }}>{row.val1}</div>
                    <div style={{ padding: "10px", color: C.text }}>{row.val2}</div>
                  </div>
                ))}
              </div>

              <button 
                onClick={() => setIsCompareOpen(false)}
                style={{
                  marginTop: "20px",
                  width: "100%",
                  background: brand.color,
                  color: "#ffffff",
                  border: "none",
                  padding: "10px",
                  borderRadius: "10px",
                  fontSize: "13px",
                  fontWeight: 800,
                  cursor: "pointer"
                }}
              >
                Close Comparison
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Inter', sans-serif", paddingBottom: isMobile ? "110px" : "40px" }}>
      <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "24px 16px" }}>
        <BackRow />
        {category.type === "dynamic-products" ? (
          <DynamicProductsList categoryKey={category.categoryKey} C={C} isMobile={isMobile} />
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(auto-fill, minmax(140px, 1fr))", gap: "12px" }}>
          {category.items && category.items.length > 0 ? category.items.map((item, idx) => (
            <div key={idx}
              onClick={() => onItemClick && onItemClick(item)}
              style={{
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-start",
                background: C.bgSecondary, padding: isMobile ? "12px 8px" : "16px 12px", borderRadius: "14px",
                border: `1px solid ${C.border}`, textAlign: "center", gap: "10px", cursor: "pointer",
                transition: "all 0.2s"
              }}
              onMouseEnter={e => e.currentTarget.style.borderColor = C.teal}
              onMouseLeave={e => e.currentTarget.style.borderColor = C.border}
            >
              {item.icon && <div style={{ color: C.teal, fontSize: isMobile ? "20px" : "24px" }}>{item.icon}</div>}
              <div style={{ fontSize: isMobile ? "12px" : "14px", fontWeight: 700, color: C.text, lineHeight: 1.2 }}>
                {item.label === "Co-Brand" ? t('home.breadcrumbs.cobrand', 'Co-Brand') : 
                 item.label === "FD Based Cards" ? t('home.breadcrumbs.fdBasedCards', 'FD Based Cards') : 
                 category.id === "attractive-sections" ? t('attractiveCards.' + item.id, item.label) :
                 t(category.id + 'List.' + item.label.toLowerCase().replace(/[^a-z0-9]/g, ''), item.label)}
              </div>
            </div>
          )) : (
            <div style={{ color: C.textLight, gridColumn: "1 / -1", textAlign: "center", padding: "40px" }}>{t('home.noItems', 'No items available in this category.')}</div>
          )}
          </div>
        )}
      </div>
    </div>
  );
}





function FastagPage({ onBack, C, isMobile, breadcrumbs }) {
  const { t } = useTranslation();
  const [vehicleNo, setVehicleNo] = useState("");
  const [amount, setAmount] = useState("");
  const [bank, setBank] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const handleRecharge = (e) => {
    e.preventDefault();
    if (!vehicleNo || !amount || !bank) return;
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setSuccess(true);
    }, 1500);
  };

  return (
    <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Inter', sans-serif", paddingBottom: isMobile ? "110px" : "40px" }}>
      <div style={{ maxWidth: "800px", margin: "0 auto", padding: "24px 16px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", fontSize: "14px", color: "#64748b", marginBottom: "20px" }}>
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={idx}>
                {idx > 0 && <span>/</span>}
                {isLast ? (
                  <span style={{ color: "#059669", fontWeight: 500 }}>
                    {crumb.label}
                  </span>
                ) : crumb.action ? (
                  <span 
                    onClick={crumb.action} 
                    style={{ cursor: "pointer" }}
                    onMouseEnter={(e) => e.target.style.textDecoration = "underline"}
                    onMouseLeave={(e) => e.target.style.textDecoration = "none"}
                  >
                    {crumb.label}
                  </span>
                ) : (
                  <span>{crumb.label}</span>
                )}
              </React.Fragment>
            );
          })}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "24px" }}>
          <button onClick={onBack} style={{ background: "none", border: "none", color: C.text, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: "8px", borderRadius: "50%", transition: "background 0.2s" }} onMouseEnter={e => e.target.style.background = C.bgSecondary} onMouseLeave={e => e.target.style.background = "none"}>
            <FaArrowLeft size={18} />
          </button>
          <h2 style={{ margin: 0, fontSize: isMobile ? "20px" : "26px", fontWeight: 800, color: C.text }}>
            {t('moneyTransfer.fastag', 'FASTag Recharge')}
          </h2>
        </div>

        <div style={{ background: C.card, padding: "48px 24px", borderRadius: "20px", border: `1px solid ${C.border}`, textAlign: "center", boxShadow: "0 8px 24px rgba(0,0,0,0.02)", display: "flex", flexDirection: "column", alignItems: "center", gap: "16px" }}>
          <div style={{ width: "64px", height: "64px", borderRadius: "50%", background: `${C.teal}20`, color: C.teal, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "32px" }}>
            🚗
          </div>
          <div>
            <h3 style={{ fontSize: "22px", fontWeight: 800, color: C.text, margin: "0 0 8px" }}>
              FASTag Recharge Coming Soon
            </h3>
            <p style={{ fontSize: "14px", color: C.textLight, maxWidth: "460px", margin: "0 auto", lineHeight: 1.6 }}>
              We're integrating FASTag payment gateway and NPCI NETC APIs to bring you instant automated recharges. This feature will be live soon!
            </p>
          </div>
          <button onClick={onBack} style={{ background: C.teal, color: "#fff", border: "none", padding: "10px 24px", borderRadius: "10px", fontWeight: 700, cursor: "pointer", marginTop: "12px" }}>
            Go Back
          </button>
        </div>
      </div>
    </div>
  );
}

function TravelBookingPage({ onBack, C, isMobile, breadcrumbs }) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState("flight");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [date, setDate] = useState("");
  const [hotelDest, setHotelDest] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState(null);

  const handleSearch = (e) => {
    e.preventDefault();
    setSearching(true);
    setTimeout(() => {
      setSearching(false);
      setSearchResults(true);
    }, 1200);
  };

  const tabs = [
    { id: "flight", label: "Flights", icon: <FaPlane /> },
    { id: "train", label: "Trains", icon: <FaTrain /> },
    { id: "bus", label: "Buses", icon: <FaBus /> },
    { id: "hotel", label: "Hotels", icon: <FaHotel /> }
  ];

  return (
    <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Inter', sans-serif", paddingBottom: isMobile ? "110px" : "40px" }}>
      <div style={{ maxWidth: "800px", margin: "0 auto", padding: "24px 16px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", fontSize: "14px", color: "#64748b", marginBottom: "20px" }}>
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={idx}>
                {idx > 0 && <span>/</span>}
                {isLast ? (
                  <span style={{ color: "#059669", fontWeight: 500 }}>
                    {crumb.label}
                  </span>
                ) : crumb.action ? (
                  <span 
                    onClick={crumb.action} 
                    style={{ cursor: "pointer" }}
                    onMouseEnter={(e) => e.target.style.textDecoration = "underline"}
                    onMouseLeave={(e) => e.target.style.textDecoration = "none"}
                  >
                    {crumb.label}
                  </span>
                ) : (
                  <span>{crumb.label}</span>
                )}
              </React.Fragment>
            );
          })}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "24px" }}>
          <button onClick={onBack} style={{ background: "none", border: "none", color: C.text, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: "8px", borderRadius: "50%", transition: "background 0.2s" }} onMouseEnter={e => e.target.style.background = C.bgSecondary} onMouseLeave={e => e.target.style.background = "none"}>
            <FaArrowLeft size={18} />
          </button>
          <h2 style={{ margin: 0, fontSize: isMobile ? "20px" : "26px", fontWeight: 800, color: C.text }}>
            {t('sections.travelTransit', 'Travel & Transit Booking')}
          </h2>
        </div>

        <div style={{ display: "flex", gap: "8px", marginBottom: "20px", borderBottom: `1px solid ${C.border}`, paddingBottom: "10px", overflowX: "auto" }}>
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => { setActiveTab(tab.id); setSearchResults(null); }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                background: activeTab === tab.id ? C.teal : "none",
                color: activeTab === tab.id ? "#fff" : C.text,
                border: activeTab === tab.id ? `1px solid ${C.teal}` : `1px solid ${C.border}`,
                padding: "8px 16px",
                borderRadius: "10px",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
                transition: "all 0.2s",
                whiteSpace: "nowrap"
              }}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {searchResults ? (
          <div style={{ background: C.card, padding: "30px", borderRadius: "20px", border: `1px solid ${C.border}`, textAlign: "center", boxShadow: "0 8px 24px rgba(0,0,0,0.05)" }}>
            <h3 style={{ margin: "0 0 10px 0", color: C.text, fontSize: "18px", fontWeight: 800 }}>Search Results Found!</h3>
            <p style={{ margin: "0 0 20px 0", color: C.textLight, fontSize: "14px" }}>We found several premium options for your request. Proceeding to checkout partner gateway...</p>
            <button onClick={() => setSearchResults(null)} style={{ background: C.teal, color: "#fff", border: "none", padding: "10px 24px", borderRadius: "10px", fontWeight: 700, cursor: "pointer" }}>
              Modify Search
            </button>
          </div>
        ) : (
          <form onSubmit={handleSearch} style={{ background: C.card, padding: "24px", borderRadius: "20px", border: `1px solid ${C.border}`, display: "flex", flexDirection: "column", gap: "16px", boxShadow: "0 8px 24px rgba(0,0,0,0.02)" }}>
            {activeTab !== "hotel" ? (
              <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: "16px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: C.textLight, marginBottom: "6px" }}>From</label>
                  <input 
                    type="text" 
                    value={from}
                    onChange={e => setFrom(e.target.value)}
                    placeholder="Origin City / Station" 
                    required
                    style={{ width: "100%", padding: "12px", borderRadius: "10px", border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: "14px", boxSizing: "border-box" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: C.textLight, marginBottom: "6px" }}>To</label>
                  <input 
                    type="text" 
                    value={to}
                    onChange={e => setTo(e.target.value)}
                    placeholder="Destination City / Station" 
                    required
                    style={{ width: "100%", padding: "12px", borderRadius: "10px", border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: "14px", boxSizing: "border-box" }}
                  />
                </div>
              </div>
            ) : (
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: C.textLight, marginBottom: "6px" }}>Destination or Hotel Name</label>
                <input 
                  type="text" 
                  value={hotelDest}
                  onChange={e => setHotelDest(e.target.value)}
                  placeholder="e.g. Mumbai, Goa" 
                  required
                  style={{ width: "100%", padding: "12px", borderRadius: "10px", border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: "14px", boxSizing: "border-box" }}
                />
              </div>
            )}

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 700, color: C.textLight, marginBottom: "6px" }}>Travel Date</label>
              <input 
                type="date" 
                value={date}
                onChange={e => setDate(e.target.value)}
                required
                style={{ width: "100%", padding: "12px", borderRadius: "10px", border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: "14px", boxSizing: "border-box" }}
              />
            </div>

            <button 
              type="submit" 
              disabled={searching}
              style={{ width: "100%", background: C.teal, color: "#fff", border: "none", padding: "14px", borderRadius: "12px", fontSize: "15px", fontWeight: 800, cursor: "pointer", marginTop: "10px" }}
            >
              {searching ? "Searching..." : `Search ${tabs.find(t => t.id === activeTab).label}`}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function Home({ onNavigate }) {
  const { C } = useTheme();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();
  const [bannerIndex, setBannerIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [activeCategory, setActiveCategory] = useState(null);
  const [verifyCard, setVerifyCard] = useState(null);
  const [selectedPopularCard, setSelectedPopularCard] = useState(null);
  const [isTickerPaused, setIsTickerPaused] = useState(false);
  const [dynamicBanners, setDynamicBanners] = useState([]);
  const [services, setServices] = useState([]);
  const [settings, setSettings] = useState({});
  const [cmsSections, setCmsSections] = useState([]);
  const [dynamicProducts, setDynamicProducts] = useState([]);
  const { activeBanks } = useActiveBanks();
  const dynamicBanks = React.useMemo(() => {
    return activeBanks.map(b => ({
      id: b.slug,
      label: b.name,
      image: b.logo,
      dbId: b.id
    }));
  }, [activeBanks]);
  const [creditCardBanks, setCreditCardBanks] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = sessionStorage.getItem('gkp_cc_banks');
        const cachedTime = sessionStorage.getItem('gkp_cc_banks_time');
        if (cached && cachedTime && (Date.now() - Number(cachedTime) < 5 * 60 * 1000)) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch (_) {}
    }
    return [];
  });

  useEffect(() => {
    let isCurrent = true;
    const cacheKey = 'gkp_cc_banks';
    const cachedTimeKey = 'gkp_cc_banks_time';

    const fetchCreditCardBanks = async () => {
      // Check session cache first
      try {
        const cached = sessionStorage.getItem(cacheKey);
        const cachedTime = sessionStorage.getItem(cachedTimeKey);
        if (cached && cachedTime && (Date.now() - Number(cachedTime) < 5 * 60 * 1000)) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const cleanCached = parsed.filter(isCreditCardBank);
            if (isCurrent) setCreditCardBanks(cleanCached);
            return;
          }
        }
      } catch (_) {}

      try {
        const res = await api.get('/banks/active?category=credit_card');
        const bankData = res.data?.data;
        if (res.data?.success && Array.isArray(bankData) && bankData.length > 0) {
          const mapped = bankData.map(bank => {
            const slug = String(bank.short_code || '').toLowerCase();
            const staticBank = banksList.find(item => item.id === slug);
            return {
              id: slug || bank.id,
              label: bank.bank_name || bank.name,
              image: bank.logo || staticBank?.image,
              dbId: bank.id,
              slug,
              short_code: bank.short_code
            };
          });

          // Exclude non-credit card finance / loan companies
          const filtered = mapped.filter(isCreditCardBank);

          if (isCurrent) {
            setCreditCardBanks(filtered);
            try {
              sessionStorage.setItem(cacheKey, JSON.stringify(filtered));
              sessionStorage.setItem(cachedTimeKey, String(Date.now()));
            } catch (_) {}
          }
          return;
        }
      } catch (err) {
        console.warn("Failed to load credit card banks:", err);
      }

      // Graceful fallback to activeBanks from context if specialized query failed
      if (isCurrent && dynamicBanks?.length > 0 && creditCardBanks.length === 0) {
        setCreditCardBanks(dynamicBanks.filter(isCreditCardBank));
      }
    };

    fetchCreditCardBanks();
    return () => {
      isCurrent = false;
    };
  }, [dynamicBanks]);
  const [popularProducts, setPopularProducts] = useState([]);
  const [dynamicLtfCards, setDynamicLtfCards] = useState([]);

  const getSectionItems = (sectionKey, fallbackData) => {
    const cmsSection = cmsSections.find(s => s.key === sectionKey);
    if (cmsSection && cmsSection.is_active && cmsSection.items?.length > 0) {
      return cmsSection.items.map(item => {
        if (typeof item.icon === 'string') {
          const IconComp = DYNAMIC_ICON_MAP[item.icon] || FaRegCreditCard;
          return { ...item, icon: <IconComp /> };
        }
        return item;
      });
    }
    return fallbackData;
  };

  const searchItem = useSearchStore(state => state.searchItem);
  const setSearchItem = useSearchStore(state => state.setSearchItem);

  useEffect(() => {
    let isCurrent = true;
    const fetchBannersSettingsAndCms = async () => {
      const apiBase = getApiV1Url();

      // Check session caches first
      let cachedBanners = null;
      let cachedSettings = null;
      let cachedCms = null;
      let cachedProducts = null;
      let cachedServices = null;

      try { cachedBanners = JSON.parse(sessionStorage.getItem('gkp_banners') || 'null'); } catch (e) {}
      try { cachedSettings = JSON.parse(sessionStorage.getItem('gkp_settings') || 'null'); } catch (e) {}
      try { cachedCms = JSON.parse(sessionStorage.getItem('gkp_cms') || 'null'); } catch (e) {}
      try { cachedProducts = JSON.parse(sessionStorage.getItem('gkp_all_products') || 'null'); } catch (e) {}
      try { cachedServices = JSON.parse(sessionStorage.getItem('gkp_services') || 'null'); } catch (e) {}

      if (cachedBanners) setDynamicBanners(cachedBanners);
      if (cachedSettings) setSettings(cachedSettings);
      if (cachedCms) setCmsSections(cachedCms);
      if (cachedProducts) setDynamicProducts(cachedProducts);
      if (cachedServices) setServices(cachedServices);

      // Concurrent parallel fetch using Promise.allSettled (eliminating waterfall delay)
      const fetchPromises = [
        !cachedBanners ? fetch(`${apiBase}/banners?page=home`).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null),
        !cachedSettings ? fetch(`${apiBase}/settings`).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null),
        !cachedCms ? fetch(`${apiBase}/cms/sections`).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null),
        !cachedProducts ? fetch(`${apiBase}/products?limit=1000`).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null),
        !cachedServices ? fetch(`${apiBase}/service-catalog`).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null),
        fetch(`${apiBase}/products?category=credit_card&status=Active&is_popular=true&limit=12`).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch(`${apiBase}/products?status=Active&category=credit_card&sub_category=ltf&limit=20`).then(r => r.ok ? r.json() : null).catch(() => null)
      ];

      const results = await Promise.allSettled(fetchPromises);
      if (!isCurrent) return;

      const [bannersRes, settingsRes, cmsRes, productsRes, servicesRes, popularRes, ltfRes] = results;

      if (bannersRes.status === 'fulfilled' && bannersRes.value?.success && bannersRes.value.data?.length > 0) {
        setDynamicBanners(bannersRes.value.data);
        try { sessionStorage.setItem('gkp_banners', JSON.stringify(bannersRes.value.data)); } catch (e) {}
      }

      if (settingsRes.status === 'fulfilled' && settingsRes.value?.success && settingsRes.value.data) {
        setSettings(settingsRes.value.data);
        try { sessionStorage.setItem('gkp_settings', JSON.stringify(settingsRes.value.data)); } catch (e) {}
      }

      if (cmsRes.status === 'fulfilled' && cmsRes.value?.success && cmsRes.value.data?.length > 0) {
        setCmsSections(cmsRes.value.data);
        try { sessionStorage.setItem('gkp_cms', JSON.stringify(cmsRes.value.data)); } catch (e) {}
      }

      if (productsRes.status === 'fulfilled' && productsRes.value?.success && productsRes.value.data?.length > 0) {
        setDynamicProducts(productsRes.value.data);
        try { sessionStorage.setItem('gkp_all_products', JSON.stringify(productsRes.value.data)); } catch (e) {}
      }

      if (servicesRes.status === 'fulfilled' && servicesRes.value?.success && servicesRes.value.data) {
        setServices(servicesRes.value.data);
        try { sessionStorage.setItem('gkp_services', JSON.stringify(servicesRes.value.data)); } catch (e) {}
      }

      if (popularRes.status === 'fulfilled' && popularRes.value?.success && popularRes.value.data?.length > 0) {
        const mapped = popularRes.value.data.map(p => ({
          name: p.name,
          bank: p.bank_name || p.bank_code || 'Bank',
          features: Array.isArray(p.features) ? p.features.slice(0, 3) : (p.short_description ? [p.short_description] : ['Premium Rewards']),
          image: p.card_image_url || p.image_url || p.thumbnail_url || p.logo,
          slug: p.slug || p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
          product: p
        }));
        setPopularProducts(mapped);
      }

      if (ltfRes.status === 'fulfilled' && ltfRes.value?.success && ltfRes.value.data?.length > 0) {
        const mapped = ltfRes.value.data.map(p => ({
          name: p.name,
          desc: p.description || (Array.isArray(p.features) ? p.features.join(', ') : (typeof p.features === 'string' ? p.features : '')) || 'Lifetime Free Credit Card',
          bankName: p.bank_name || 'Partner Bank',
          bankId: p.bank_code ? p.bank_code.toLowerCase() : 'unknown',
          image: p.card_image_url || p.logo,
          product: p
        }));
        setDynamicLtfCards(mapped);
      }
    };

    fetchBannersSettingsAndCms();
    return () => { isCurrent = false; };
  }, []);

  useEffect(() => {
    const path = location.pathname;
    
    if (path === "/") {
      setActiveCategory(null);
      return;
    }
    
    // Parse /credit-cards/lifetime-free-credit-cards-ltf
    if (path === "/credit-cards/lifetime-free-credit-cards-ltf") {
      const ltfSource = dynamicLtfCards;
      setActiveCategory({
        id: "ltf-detail-page",
        title: "Lifetime Free Credit Cards (LTF)",
        titleKey: "home.ltfCardsTitle",
        parentId: "credit-cards",
        items: ltfSource.map(card => ({
          id: card.id || card.slug || card.name.toLowerCase().replace(/\s+/g, "-"),
          label: card.name,
          icon: <FaRegCreditCard />
        }))
      });
      return;
    }
    
    // Parse /credit-cards/:bankId-bank/:type
    const cardsSubMatch = path.match(/^\/credit-cards\/([^/]+)-bank\/([^/]+)$/);
    if (cardsSubMatch) {
      const bankId = cardsSubMatch[1];
      const typeParam = cardsSubMatch[2]; // co-brand or fd-based-cards
      const type = typeParam === "co-brand" ? "cobrand" : "fd";
      setActiveCategory({
        id: `${type}-${bankId}`,
        title: type === "cobrand" ? "Co-Brand" : "FD Based Cards",
        titleKey: type === "cobrand" ? "home.breadcrumbs.cobrand" : "home.breadcrumbs.fdBasedCards",
        parentId: `bank-${bankId}`,
        items: []
      });
      return;
    }

    // Parse /credit-cards/:bankId-bank
    const cardsMatch = path.match(/^\/credit-cards\/([^/]+)-bank$/);
    if (cardsMatch) {
      const bankId = cardsMatch[1];
      if (isHdfcBankItem(bankId)) {
        window.location.href = HDFC_DIRECT_APPLY_URL;
        return;
      }
      const bankItem = (dynamicBanks && dynamicBanks.find(b => b.id === bankId)) || banksList.find(b => b.id === bankId);
      if (bankItem) {
        const dbBankProducts = (Array.isArray(dynamicProducts) ? dynamicProducts : []).filter(p => 
          (p.bank_id === bankItem.dbId || p.bank_id === bankItem.id || String(p.bank_id) === String(bankItem.dbId)) &&
          (!p.category || p.category === 'credit_card' || p.category.toLowerCase().includes('card'))
        );
        
        if (dbBankProducts.length > 0) {
          const dynamicSections = [
            {
              section: "All Credit Cards",
              cards: dbBankProducts.map(p => ({
                id: p.id,
                name: p.name,
                desc: p.description || (Array.isArray(p.features) ? p.features.join(', ') : (typeof p.features === 'string' ? p.features : '')) || "Unlock premium reward points, fuel cashback, and dining privileges.",
                highlights: p.benefits ? p.benefits.split(',').map(s => s.trim()) : ["Zero Joining Fee", "Premium Lounge Access"],
                link: p.redirect_url || p.apply_url || "",
                image: p.logo || p.thumbnail_url || null,
                productId: p.id,
                isApplyAction: true,
                bankId: bankId,
                bankName: bankItem.label
              }))
            }
          ];
          setActiveCategory({
            id: `bank-${bankId}`,
            title: bankItem.label,
            titleKey: `banks.${bankId}`,
            parentId: "credit-cards",
            type: "bank-detail",
            sections: dynamicSections
          });
        } else {
          setActiveCategory({
            id: `bank-${bankId}`,
            title: bankItem.label,
            titleKey: `banks.${bankId}`,
            parentId: "credit-cards",
            items: [
              { id: `cobrand-${bankId}`, label: "Co-Brand", icon: <FaLaptopHouse /> },
              { id: `fd-${bankId}`, label: "FD Based Cards", icon: <FaUniversity /> }
            ]
          });
        }
      }
      return;
    }

    // Parse /attractive-cards-loans/:catParam
    const attractiveMatch = path.match(/^\/attractive-cards-loans\/([^/]+)$/);
    if (attractiveMatch) {
      const catParam = attractiveMatch[1];
      const attractiveIds = {
        "personal-loan": "personal-loan",
        "lifetime-free-cards": "ltf-cards",
        "cibil-loan": "cibil-loans",
        "loan-on-credit-card": "hdfc-cc-loan",
        "smart-emi-card": "smart-emi",
        "fd-backed-card": "secured-cards",
        "upi-credit-card": "upi-cards"
      };
      const catId = attractiveIds[catParam];
      const cat = attractiveCategories.find(c => c.id === catId);
      if (cat) {
        setActiveCategory({
          id: cat.id,
          title: cat.title,
          titleKey: `attractiveCards.${cat.id}`,
          parentId: "attractive-sections",
          type: cat.type || "hierarchy",
          items: cat.items
        });
      }
      return;
    }

    // Parse /category/:categoryKey
    const categoryMatch = path.match(/^\/category\/([^/]+)$/);
    if (categoryMatch) {
      const categoryKey = categoryMatch[1];
      const categoryName = categoryKey.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      setActiveCategory({
        id: `category-${categoryKey}`,
        title: categoryName,
        parentId: categoryKey.includes("loan") ? "loans" : (categoryKey.includes("insurance") ? "insurance" : "credit-cards"),
        type: "dynamic-products",
        categoryKey: categoryKey
      });
      return;
    }

    // Direct path matchers
    if (path === "/loans") {
      setActiveCategory({ id: "loans", title: "Loans", titleKey: "sections.loans", items: getSectionItems("loans", loansData) });
    } else if (path === "/insurance") {
      setActiveCategory({ id: "insurance", title: "Insurance", titleKey: "sections.insurance", items: getSectionItems("insurance", insuranceData) });
    } else if (path === "/credit-cards") {
      setActiveCategory({ id: "credit-cards", title: "Credit Cards", titleKey: "home.breadcrumbs.creditCards", items: (dynamicBanks.length > 0 ? dynamicBanks : banksList).filter(isCreditCardBank) });
    } else if (path === "/services") {
      setActiveCategory({ id: "services", title: "Services", titleKey: "sections.businessServices", items: getSectionItems("recharge", servicesData) });
    } else if (path === "/travel-transit") {
      setActiveCategory({ id: "travel-transit", title: "Travel & Transit", titleKey: "sections.travelTransit", items: getSectionItems("travel", travelTransitData) });
    } else if (path === "/attractive-cards-loans") {
      setActiveCategory({ id: "attractive-sections", title: "Attractive Cards & Loans", titleKey: "sections.attractiveCards", items: getSectionItems("attractive_cards", attractiveCategories) });
    } else if (path === "/money-transfer/fastag") {
      setActiveCategory({ id: "fastag", title: "FASTag Recharge", titleKey: "moneyTransfer.fastag", items: [] });
    } else if (path === "/travel-transit/flight-booking") {
      setActiveCategory({ id: "flight-booking", title: "Travel & Transit Booking", titleKey: "sections.travelTransit", items: [] });
    }
  }, [location.pathname, dynamicProducts, dynamicBanks, dynamicLtfCards]);

  const attractiveImages = {
    "ltf-cards": ltfImg,
    "cibil-loans": cibilImg,
    "hdfc-cc-loan": hdfcCcLoanImg,
    "smart-emi": smartEmiImg,
    "secured-cards": securedImg,
    "upi-cards": upiImg
  };

  const moneyTransferImages = {
    "to mobile": toMobileImg,
    "recharge": rechargeImg,
    "electricity": electricityImg,
    "loan repay": loanRepayImg,
    "fastag": fastagImg
  };

  const travelTransitImages = {
    "flight": flightImg,
    "train": trainImg,
    "bus": busImg,
    "hotels": hotelImg
  };


  const localBannerMap = {
    'lifetimefree card.png': ltfBanner,
    'loan.png': loanBanner,
    'insurance.png': insuranceBanner,
    'smart emi.png': emiBanner,
    'emi.jpeg': emiNewBanner,
    'hdfc pixel card.png': hdfcBanner,
    'offerbanner.png': offerBanner
  };

  const getBannerAction = (title, image_url) => {
    const tLower = (title || "").toLowerCase();
    const imgLower = (image_url || "").toLowerCase();
    if (tLower.includes("pixel") || imgLower.includes("pixel")) {
      return () => navigate("/cards/hdfc");
    }
    if (tLower.includes("lifetime") || tLower.includes("ltf") || imgLower.includes("lifetimefree")) {
      return () => navigate("/credit-cards/lifetime-free-credit-cards-ltf");
    }
    if (tLower.includes("personal loan") || tLower.includes("business loan") || tLower.includes("loans") || imgLower.includes("loan")) {
      return () => navigate("/loans");
    }
    if (tLower.includes("insurance") || imgLower.includes("insurance")) {
      return () => navigate("/insurance");
    }
    if (tLower.includes("emi") || imgLower.includes("emi")) {
      return () => navigate("/attractive-cards-loans/smart-emi-card");
    }
    if (tLower.includes("offer") || imgLower.includes("offer")) {
      return () => navigate("/credit-cards");
    }
    return () => navigate("/credit-cards");
  };

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeCategory]);

  // Handle Search events from Navbar
  useEffect(() => {
    if (searchItem) {
      if (searchItem.type === "category") {
        if (searchItem.target.id === "credit-cards") {
          navigate("/credit-cards");
        } else if (searchItem.target.id === "loans") {
          navigate("/loans");
        } else if (searchItem.target.id === "insurance") {
          navigate("/insurance");
        } else if (searchItem.target.id === "services") {
          navigate("/services");
        } else if (searchItem.target.id === "ltf-detail-page") {
          navigate("/credit-cards/lifetime-free-credit-cards-ltf");
        } else if (searchItem.target.id.startsWith("bank-")) {
          const bankId = searchItem.target.id.split("-")[1];
          navigate(`/cards/${bankId}`);
        } else {
          const attractiveCat = attractiveCategories.find(c => c.id === searchItem.target.id);
          if (attractiveCat) {
            handleAttractiveCategoryClick(attractiveCat);
          } else if (searchItem.target.id === "attractive-sections") {
            navigate("/attractive-cards-loans");
          }
        }
      } else if (searchItem.type === "loan") {
        navigate("/loans");
      } else if (searchItem.type === "insurance") {
        navigate("/insurance");
      } else if (searchItem.type === "service") {
        navigate("/services");
      } else if (searchItem.type === "card") {
        if (searchItem.target.id === "ltf-detail-page") {
          navigate("/credit-cards/lifetime-free-credit-cards-ltf");
        } else if (searchItem.target.id.startsWith("bank-")) {
          const bankId = searchItem.target.id.split("-")[1];
          navigate(`/cards/${bankId}`);
        }
      } else if (searchItem.type === "info") {
        if (searchItem.target.id === "terms-and-conditions") {
          navigate("/terms-and-conditions");
        } else if (searchItem.target.id === "privacy-policy") {
          navigate("/privacy-policy");
        } else if (searchItem.target.id === "contact") {
          navigate("/contact");
        } else if (searchItem.target.id === "login") {
          navigate("/login");
        } else if (searchItem.target.id === "register") {
          navigate("/register");
        } else if (searchItem.target.id === "admin-login") {
          navigate("/admin-login");
        }
      } else if (searchItem.type === "partner") {
        if (searchItem.target.id === "partner-dashboard") {
          navigate("/partner/dashboard");
        } else if (searchItem.target.id === "partner-wallet") {
          navigate("/partner/wallet");
        } else if (searchItem.target.id === "partner-applications") {
          navigate("/partner/applications");
        } else if (searchItem.target.id === "partner-profile") {
          navigate("/partner/profile");
        }
      } else if (searchItem.type === "payment") {
        if (searchItem.target.id === "fastag") {
          navigate("/money-transfer/fastag");
        } else {
          navigate("/");
        }
      } else if (searchItem.type === "travel") {
        if (searchItem.target.id === "flight-booking") {
          navigate("/travel-transit/flight-booking");
        } else {
          navigate("/travel-transit");
        }
      }
      setSearchItem(null); // Reset store
    }
  }, [searchItem]);

  const handleBannerClick = () => {
    setIsPaused(true);
    setTimeout(() => setIsPaused(false), 5000);
  };

  const getBreadcrumbs = (cat) => {
    const crumbs = [{ label: t('home.breadcrumbs.home', 'Home'), action: () => navigate("/") }];
    
    if (!cat) return crumbs;

    if (cat.id.startsWith("cobrand-") || cat.id.startsWith("fd-")) {
      const bankId = cat.id.split("-")[1];
      const bankName = (dynamicBanks && dynamicBanks.find(b => b.id === bankId))?.label || banksList.find(b => b.id === bankId)?.label || "Bank";
      crumbs.push({ 
        label: t('home.breadcrumbs.creditCards', 'Credit Cards'), 
        action: () => {
          if (location.pathname === "/credit-cards") {
            setActiveCategory({ id: "credit-cards", title: "Credit Cards", titleKey: "home.breadcrumbs.creditCards", items: dynamicBanks.length > 0 ? dynamicBanks : banksList });
          } else {
            navigate("/credit-cards");
          }
        } 
      });
      crumbs.push({ 
        label: t('banks.' + bankId, bankName), 
        action: () => handleItemClick({ id: bankId, label: bankName }) 
      });
      crumbs.push({ label: cat.id.startsWith("cobrand-") ? t('home.breadcrumbs.cobrand', 'Co-Brand') : t('home.breadcrumbs.fdBasedCards', 'FD Based Cards'), action: null });
    } else if (cat.parentId === "credit-cards" || cat.id.startsWith("bank-")) {
      crumbs.push({ 
        label: t('home.breadcrumbs.creditCards', 'Credit Cards'), 
        action: () => {
          if (location.pathname === "/credit-cards") {
            setActiveCategory({ id: "credit-cards", title: "Credit Cards", titleKey: "home.breadcrumbs.creditCards", items: dynamicBanks.length > 0 ? dynamicBanks : banksList });
          } else {
            navigate("/credit-cards");
          }
        } 
      });
      crumbs.push({ label: t(cat.titleKey || cat.title, cat.title), action: null });
    } else if (cat.id === "credit-cards") {
      crumbs.push({ label: t('home.breadcrumbs.creditCards', 'Credit Cards'), action: null });
    } else if (cat.id === "loans") {
      crumbs.push({ label: t('sections.loans', 'Loans'), action: null });
    } else if (cat.id === "insurance") {
      crumbs.push({ label: t('sections.insurance', 'Insurance'), action: null });
    } else if (cat.id === "services") {
      crumbs.push({ label: t('sections.businessServices', 'Services'), action: null });
    } else if (cat.id === "travel-transit") {
      crumbs.push({ label: t('sections.travelTransit', 'Travel & Transit'), action: null });
    } else if (cat.id === "attractive-sections") {
      crumbs.push({ label: t('sections.attractiveCards', 'Attractive Cards & Loans'), action: null });
    } else if (cat.parentId === "attractive-sections") {
      crumbs.push({ 
        label: t('sections.attractiveCards', 'Attractive Cards & Loans'), 
        action: () => {
          if (location.pathname === "/attractive-cards-loans") {
            setActiveCategory({ id: "attractive-sections", title: "Attractive Cards & Loans", titleKey: "sections.attractiveCards", items: attractiveCategories });
          } else {
            navigate("/attractive-cards-loans");
          }
        } 
      });
      crumbs.push({ label: t(cat.titleKey || cat.title, cat.title), action: null });
    } else {
      crumbs.push({ label: t('home.breadcrumbs.attractiveSections', 'Attractive Sections'), action: () => navigate("/") });
      crumbs.push({ label: t(cat.titleKey || cat.title, cat.title), action: null });
    }
    
    return crumbs;
  };

  const handleBottomNavClick = (id) => {
    if (id === "home") navigate("/");
    else if (id === "credit-cards") navigate("/credit-cards");
    else if (id === "loans") navigate("/loans");
    else if (id === "insurance") navigate("/insurance");
    else if (id === "investment") setActiveCategory({ id: "investment", title: "Investment", titleKey: "home.investment", items: [] });
    else if (id === "services") navigate("/services");
    else if (id === "travel-transit") navigate("/travel-transit");
  };

  const handleItemClick = (item) => {
    if (item.isApplyAction) {
      const cardDetails = {
        cardName: item.label,
        bankName: item.bankName || "Partner Bank",
        bankId: item.bankId || "unknown",
        product: item.product
      };
      resolveAndApply(item.productId || item.label || item.id, {
        onInternalForm: () => setVerifyCard(cardDetails),
        onExternalUrl: (applyLink) => setVerifyCard({ ...cardDetails, applyLink })
      });
      return;
    }

    if (isHdfcBankItem(item)) {
      setVerifyCard({
        cardName: "HDFC Bank Credit Card",
        bankName: "HDFC Bank",
        bankId: "hdfc",
        applyLink: HDFC_DIRECT_APPLY_URL
      });
      return;
    }

    if (activeCategory?.id === "ltf-detail-page") {
      const displayLtf = dynamicLtfCards.length > 0 ? dynamicLtfCards : ltfCards;
      const matchedLtf = displayLtf.find(c => c.name === item.label);
      if (matchedLtf) {
        const nameLower = matchedLtf.name.toLowerCase();
        let bankId = matchedLtf.bankId || "unknown";
        let bankName = matchedLtf.bankName || "Partner Bank";
        if (bankId === "unknown" || bankId === "partner bank") {
          if (nameLower.includes("hdfc")) {
            bankId = "hdfc";
            bankName = "HDFC Bank";
          } else if (nameLower.includes("axis")) {
            bankId = "axis";
            bankName = "Axis Bank";
          } else if (nameLower.includes("bob") || nameLower.includes("baroda")) {
            bankId = "bob";
            bankName = "Bank of Baroda";
          } else if (nameLower.includes("federal") || nameLower.includes("scapia")) {
            bankId = "federal";
            bankName = "Federal Bank";
          } else if (nameLower.includes("au bank")) {
            bankId = "au";
            bankName = "AU Small Finance Bank";
          } else if (nameLower.includes("idfc")) {
            bankId = "idfc";
            bankName = "IDFC First Bank";
          } else if (nameLower.includes("indusind")) {
            bankId = "indusind";
            bankName = "IndusInd Bank";
          } else if (nameLower.includes("onecard")) {
            bankId = "onecard";
            bankName = "OneCard";
          } else if (nameLower.includes("sbm") || nameLower.includes("uni")) {
            bankId = "sbm";
            bankName = "SBM Bank";
          } else if (nameLower.includes("yes bank") || nameLower.includes("kiwi")) {
            bankId = "yes";
            bankName = "Yes Bank";
          }
        }

        resolveAndApply(matchedLtf.name, {
          onInternalForm: () => setVerifyCard({
            cardName: matchedLtf.name,
            bankName,
            bankId,
            product: matchedLtf.product
          }),
          onExternalUrl: (applyLink) => setVerifyCard({
            cardName: matchedLtf.name,
            bankName,
            bankId,
            product: matchedLtf.product,
            applyLink
          })
        });
      }
      return;
    }

    if (item.id === "ltf-detail-page-trigger") {
      navigate("/credit-cards/lifetime-free-credit-cards-ltf");
      return;
    }
    const attractiveCat = attractiveCategories.find(c => c.id === item.id);
    if (attractiveCat) {
      handleAttractiveCategoryClick(attractiveCat);
      return;
    }
    if (item.id && (item.id.startsWith("cobrand-") || item.id.startsWith("fd-"))) {
      const parts = item.id.split("-");
      const type = parts[0] === "cobrand" ? "co-brand" : "fd-based-cards";
      const bankId = parts[1];
      navigate(`/credit-cards/${bankId}-bank/${type}`);
      return;
    }
    const bankItem = (dynamicBanks && dynamicBanks.find(b => b.id === item.id || b.short_code?.toLowerCase() === item.id || b.slug === item.id)) || banksList.find(b => b.id === item.id);
    if (bankItem) {
      const slug = bankItem.slug || bankItem.short_code?.toLowerCase() || bankItem.id;
      navigate(`/cards/${slug}`);
      return;
    }
    const categoryKey = mapToCategoryKey(item);
    if (categoryKey) {
      if (categoryKey === "personal-loan") {
        navigate(`/attractive-cards-loans/personal-loan`);
      } else {
        navigate(`/category/${categoryKey}`);
      }
      return;
    }
  };

  const handleAttractiveCategoryClick = (cat) => {
    if (cat.id === "personal-loan") {
      const cardDetails = {
        cardName: cat.title || "Personal Loan",
        bankName: "Partner Bank",
        bankId: "personal-loan",
        category: "personal_loan"
      };
      resolveAndApply("personal-loan", {
        onInternalForm: () => setVerifyCard(cardDetails),
        onExternalUrl: (applyLink) => setVerifyCard({ ...cardDetails, applyLink })
      });
      return;
    }
    const attractiveSlugs = {
      "ltf-cards": "lifetime-free-cards",
      "cibil-loans": "cibil-loan",
      "hdfc-cc-loan": "loan-on-credit-card",
      "smart-emi": "smart-emi-card",
      "secured-cards": "fd-backed-card",
      "upi-cards": "upi-credit-card"
    };
    const slug = attractiveSlugs[cat.id] || cat.id;
    navigate(`/attractive-cards-loans/${slug}`);
  };

  const handleTrustBankClick = (bankId) => {
    if (isHdfcBankItem(bankId)) {
      window.location.href = HDFC_DIRECT_APPLY_URL;
      return;
    }
    const bankItem = (dynamicBanks && dynamicBanks.find(b => b.id === bankId)) || banksList.find(b => b.id === bankId);
    if (bankItem) {
      handleItemClick(bankItem);
    }
  };

  const handleBack = () => {
    if (activeCategory?.parentId === "credit-cards") {
      if (location.pathname === "/credit-cards") {
        setActiveCategory({ id: "credit-cards", title: "Credit Cards", titleKey: "home.breadcrumbs.creditCards", items: dynamicBanks.length > 0 ? dynamicBanks : banksList });
      } else {
        navigate("/credit-cards");
      }
    } else if (activeCategory?.parentId === "attractive-sections") {
      if (location.pathname === "/attractive-cards-loans") {
        setActiveCategory({ id: "attractive-sections", title: "Attractive Cards & Loans", titleKey: "sections.attractiveCards", items: attractiveCategories });
      } else {
        navigate("/attractive-cards-loans");
      }
    } else if (activeCategory?.parentId && activeCategory.parentId.startsWith("bank-")) {
      const bankId = activeCategory.parentId.replace("bank-", "");
      navigate(`/credit-cards/${bankId}-bank`);
    } else {
      navigate("/");
    }
  };

  if (activeCategory?.id === "fastag") {
    return (
      <FastagPage onBack={handleBack} C={C} isMobile={isMobile} breadcrumbs={getBreadcrumbs(activeCategory)} />
    );
  }

  if (activeCategory?.id === "flight-booking") {
    return (
      <TravelBookingPage onBack={handleBack} C={C} isMobile={isMobile} breadcrumbs={getBreadcrumbs(activeCategory)} />
    );
  }

  if (activeCategory?.id === "personal-loan" || activeCategory?.id === "category-personal_loan") {
    return (
      <React.Suspense fallback={<div style={{ padding: "40px", textAlign: "center" }}>Loading...</div>}>
        <PersonalLoanPage onBack={handleBack} C={C} isMobile={isMobile} />
      </React.Suspense>
    );
  }

  if (activeCategory) {
    return (
      <>
        <CategoryPage category={activeCategory} onBack={handleBack} onItemClick={handleItemClick} C={C} breadcrumbs={getBreadcrumbs(activeCategory)} dynamicBanks={dynamicBanks} />
        {verifyCard && (
          <React.Suspense fallback={null}>
            <CardApplyVerificationModal
              card={verifyCard}
              onClose={() => setVerifyCard(null)}
              C={C}
            />
          </React.Suspense>
        )}
      </>
    );
  }



  return (
    <>
      <SEO />
    <div style={{ background: C.bg, minHeight: "100vh", fontFamily: "'Inter', sans-serif", paddingBottom: isMobile ? "110px" : "40px" }}>
      <div style={{ maxWidth: "1200px", margin: "0 auto", padding: isMobile ? "12px 16px" : "20px 16px" }}>

        {/* ── HERO BANNER OVERHAUL ── */}
        <HeroBannerCarousel C={C} navigate={navigate} />

        {/* ── SECTION 1: Money Transfer & Payments ── */}
        {settings.section_visibility_money_transfer !== "hide" && (
          <Section title={t('sections.moneyTransfer')} C={C}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: isMobile ? "6px" : "16px", marginTop: "12px" }}>
              {getSectionItems("money_transfer", moneyTransfer).map((item, idx) => (
                <div key={idx}
                  id={`money-transfer-card-${item.label.toLowerCase().replace(/[^a-z0-9]/g, '')}`}
                  onClick={() => {
                    const id = item.id;
                    if (id === "recharge" || id === "tomobile") navigate("/recharge");
                    else if (id === "electricity") navigate("/electricity");
                    else if (id === "loanrepay") navigate("/loan-repay");
                    else if (id === "fastag") navigate("/fastag");
                    else navigate("/money-transfer");
                  }}
                  style={{
                    minWidth: 0,
                    display: "flex",
                    flexDirection: isMobile ? "column" : "row",
                    alignItems: "center",
                    justifyContent: isMobile ? "center" : "flex-start",
                    gap: isMobile ? "6px" : "12px",
                    background: C.bgSecondary,
                    padding: isMobile ? "8px 4px" : "14px 16px",
                    borderRadius: isMobile ? "10px" : "14px",
                    cursor: "pointer",
                    border: `1px solid ${C.border}`,
                    transition: "all 0.2s ease"
                  }}
                  onMouseEnter={(e) => !isMobile && (e.currentTarget.style.borderColor = C.teal)}
                  onMouseLeave={(e) => !isMobile && (e.currentTarget.style.borderColor = C.border)}
                >
                  <div style={{
                    width: isMobile ? "38px" : "58px",
                    height: isMobile ? "38px" : "58px",
                    borderRadius: isMobile ? "8px" : "12px",
                    background: C.bg,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    padding: "4px",
                    boxSizing: "border-box",
                    border: `1px solid ${C.border}`,
                    fontSize: isMobile ? "16px" : "20px",
                    color: item.color || C.teal
                  }}>
                    {item.icon}
                  </div>
                  <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: "center", justifyContent: "center", flex: 1, minWidth: 0, width: "100%" }}>
                    <div style={{ fontSize: isMobile ? "9px" : "13px", fontWeight: 700, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%", textAlign: "center" }}>
                      {t('moneyTransfer.' + item.label.toLowerCase().replace(/[^a-z0-9]/g, ''), item.label)}
                    </div>
                    {!isMobile && (
                      <div style={{ color: C.teal, display: "flex", alignItems: "center", marginLeft: "6px" }}>
                        <FaChevronRight size={12} />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* ── SECTION 8: Travel & Transit ── */}
        {settings.section_visibility_travel !== "hide" && (
          <Section title={t('sections.travelTransit')} C={C}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: isMobile ? "6px" : "16px", marginTop: "12px" }}>
              {getSectionItems("travel", travelTransitData).map((item, idx) => {
                const cleanLabel = item.label.toLowerCase().replace(/[^a-z0-9]/g, '');
                return (
                  <div key={idx} 
                    id={`travel-card-${cleanLabel}`}
                    onClick={() => navigate(item.path || "/travel-transit/flight-booking")}
                    style={{ 
                      minWidth: 0,
                      display: "flex", 
                      flexDirection: isMobile ? "column" : "row", 
                      alignItems: "center", 
                      justifyContent: isMobile ? "center" : "flex-start",
                      gap: isMobile ? "6px" : "12px", 
                      background: C.bgSecondary, 
                      padding: isMobile ? "8px 4px" : "14px 16px", 
                      borderRadius: isMobile ? "10px" : "14px", 
                      cursor: "pointer", 
                      border: `1px solid ${C.border}`, 
                      transition: "all 0.2s ease" 
                    }} 
                    onMouseEnter={(e) => !isMobile && (e.currentTarget.style.borderColor = C.teal)} 
                    onMouseLeave={(e) => !isMobile && (e.currentTarget.style.borderColor = C.border)}
                  >
                    {/* Left side Icon Box */}
                    <div style={{ 
                      width: isMobile ? "38px" : "58px", 
                      height: isMobile ? "38px" : "58px", 
                      borderRadius: isMobile ? "8px" : "12px", 
                      background: C.bg, 
                      display: "flex", 
                      alignItems: "center", 
                      justifyContent: "center", 
                      flexShrink: 0,
                      padding: "4px",
                      boxSizing: "border-box",
                      border: `1px solid ${C.border}`,
                      fontSize: isMobile ? "16px" : "20px",
                      color: C.teal
                    }}>
                      {item.icon}
                    </div>
                    
                    {/* Right side Text & Arrow */}
                    <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: "center", justifyContent: "center", flex: 1, minWidth: 0, width: "100%" }}>
                      <div style={{ fontSize: isMobile ? "9px" : "13px", fontWeight: 700, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", width: "100%", textAlign: "center" }}>
                        {t('travel-transitList.' + item.label.toLowerCase().replace(/[^a-z0-9]/g, ''), item.label)}
                      </div>
                      {!isMobile && (
                        <div style={{ color: C.teal, display: "flex", alignItems: "center", marginLeft: "6px" }}>
                          <FaChevronRight size={12} />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {/* ── SECTION 2: Attractive Cards & Loans ── */}
        {settings.section_visibility_attractive_cards !== "hide" && (() => {
          const attractiveCards = [
            { id: "personal-loan", title: "Personal Loan", desc: "Quick & easy personal loans", img: personalLoanImg, gradient: "linear-gradient(135deg, #e0eaff, #f3e8ff)", titleColor: "#2c3e50", descColor: "#34495e" },
            { id: "ltf-cards", title: "Lifetime Free Cards", desc: "Zero annual fees forever", img: ltfImg, gradient: "linear-gradient(135deg, #166397, #0F4F7A)" },
            { id: "cibil-loans", title: "CIBIL Loan", desc: "Personalized loan offers", img: cibilImg, gradient: "linear-gradient(135deg, #27ae60, #0c6b30)" },
            { id: "hdfc-cc-loan", title: "Loan on Credit Card", desc: "Instant cash on card limit", img: hdfcCcLoanImg, gradient: "linear-gradient(135deg, #8e44ad, #5b2c6f)" },
            { id: "smart-emi", title: "Smart EMI Card", desc: "No-cost EMI purchases", img: smartEmiImg, gradient: "linear-gradient(135deg, #f39c12, #d35400)" },
            { id: "secured-cards", title: "FD Backed Card", desc: "Build credit with FD", img: securedImg, gradient: "linear-gradient(135deg, #16a085, #117864)" },
            { id: "upi-cards", title: "UPI Credit Card", desc: "Pay via UPI with credit", img: upiImg, gradient: "linear-gradient(135deg, #c0392b, #962d22)" },
          ];
          const doubled = [...attractiveCards, ...attractiveCards];
          const cardW = isMobile ? 160 : 220;
          const gap = 16;
          const totalW = attractiveCards.length * (cardW + gap);
          return (
          <Section 
            title={t('sections.attractiveCards')} 
            viewAllLabel={t('home.seeAll', 'See All')}
            onViewAll={() => navigate("/attractive-cards-loans")}
            C={C}
          >
            <style>{`
              @keyframes attractive-scroll {
                0% { transform: translateX(0); }
                100% { transform: translateX(-${totalW}px); }
              }
              .attractive-carousel {
                display: flex; gap: ${gap}px; width: max-content;
                animation: attractive-scroll ${attractiveCards.length * 6}s linear infinite;
              }
              .attractive-carousel.paused { animation-play-state: paused; }
              .attractive-card {
                width: ${cardW}px; flex-shrink: 0; border-radius: 18px; overflow: hidden;
                cursor: pointer; transition: all 0.35s cubic-bezier(.4,0,.2,1);
                position: relative; display: flex; flex-direction: column; align-items: stretch;
                background: ${C.bgSecondary}; border: 1px solid ${C.border};
                padding: ${isMobile ? '8px' : '12px'};
                gap: 8px;
                height: ${isMobile ? '190px' : '250px'};
                box-sizing: border-box;
              }
              .attractive-card:hover {
                transform: translateY(-4px) scale(1.02);
                box-shadow: 0 10px 25px rgba(0,0,0,0.1);
                border-color: ${C.teal};
              }
              .attractive-card-img-container {
                width: 100%; height: ${isMobile ? '90px' : '130px'}; border-radius: 12px; overflow: hidden;
                display: flex; align-items: center; justify-content: center; flex-shrink: 0;
              }
              .attractive-card-img {
                width: 100%; height: 100%; object-fit: contain; display: block;
                transition: transform 0.5s ease;
              }
              .attractive-card:hover .attractive-card-img { transform: scale(1.06); }
              .attractive-card-text-container {
                width: 100%; flex: 1; display: flex; flex-direction: column; justify-content: flex-start; gap: 4px;
                text-align: left; padding: 4px 2px 0 2px;
              }
              .attractive-card-title {
                color: ${C.text}; font-weight: 800; font-size: ${isMobile ? '12.5px' : '15px'};
                line-height: 1.25; margin: 0;
              }
              .attractive-card-desc {
                color: ${C.textLight}; font-size: ${isMobile ? '10px' : '11.5px'};
                font-weight: 500; margin: 0; line-height: 1.3;
              }
            `}</style>
            <div 
              onMouseEnter={() => setIsTickerPaused(true)}
              onMouseLeave={() => setIsTickerPaused(false)}
              onTouchStart={() => setIsTickerPaused(true)}
              onTouchEnd={() => setIsTickerPaused(false)}
              style={{
                overflow: "hidden", width: "100%", padding: "8px 0", position: "relative",
                maskImage: "linear-gradient(to right, transparent 0%, white 4%, white 96%, transparent 100%)",
                WebkitMaskImage: "linear-gradient(to right, transparent 0%, white 4%, white 96%, transparent 100%)"
              }}
            >
              <div className={`attractive-carousel ${isTickerPaused ? "paused" : ""}`}>
                {doubled.map((card, idx) => (
                  <div 
                    key={`${card.id}-${idx}`} 
                    className="attractive-card"
                    onClick={() => handleAttractiveCategoryClick(card)}
                  >
                    {/* Top Div: Image Container */}
                    <div className="attractive-card-img-container">
                      <img src={card.img} alt={card.title} className="attractive-card-img" />
                    </div>

                    {/* Bottom Div: Text Container */}
                    <div className="attractive-card-text-container">
                      <h3 className="attractive-card-title">{t('attractiveCards.' + card.id, card.title)}</h3>
                      <p className="attractive-card-desc">{card.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Section>
          );
        })()}

        {/* ── SECTION 3: Popular Credit Cards ── */}
        {settings.section_visibility_attractive_cards !== "hide" && (
          <Section 
            title={t('sections.popularCards')} 
            viewAllLabel={t('popularCardsList.viewAll', 'View All Cards')} 
            onViewAll={() => navigate("/credit-cards")}
            C={C}
          >
            <div style={{ 
              display: "grid", 
              gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(auto-fill, minmax(150px, 1fr))", 
              gap: isMobile ? "8px" : "16px" 
            }}>
              {((() => {
                // Ensure only genuine credit cards are displayed in Popular Credit Cards
                const isCreditCard = (p) => {
                  const cat = String(p.category || p.sub_category || '').toLowerCase();
                  return cat.includes('card') || cat.includes('credit') || !cat || cat === 'credit_card';
                };

                // Keywords to prioritize the most-selling cards in India
                const mostSellingKeywords = ['millennia', 'simplyclick', 'neo', 'coral', 'league', 'byoc', 'flipkart', 'amazon', 'swiggy', 'ace', 'airtel', 'platinum'];
                const getSellingScore = (name) => {
                  const lower = (name || '').toLowerCase();
                  const foundIdx = mostSellingKeywords.findIndex(kw => lower.includes(kw));
                  return foundIdx >= 0 ? 100 - foundIdx : 0;
                };

                let cardList = [];
                if (popularProducts.length > 0) {
                  cardList = popularProducts.filter(isCreditCard);
                }
                
                if (cardList.length === 0) {
                  const dynamicPopular = (Array.isArray(dynamicProducts) ? dynamicProducts : [])
                    .filter(p => (p.is_active || p.status === 'Active') && isCreditCard(p) && (p.visibility?.is_popular || p.popular || p.is_recommended));
                  if (dynamicPopular.length > 0) {
                    cardList = dynamicPopular.map(p => ({
                      name: p.name,
                      bank: p.bank_name || p.bank_code || 'Bank',
                      features: Array.isArray(p.features) ? p.features.slice(0, 3) : (p.short_description ? [p.short_description] : ['Premium Rewards']),
                      image: p.card_image_url || p.image_url || p.thumbnail_url || p.logo,
                      slug: p.slug || p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
                      product: p
                    }));
                  } else {
                    cardList = popularCards;
                  }
                }

                // Sort by most-selling rank and return only the top most selling cards
                const sorted = [...cardList].sort((a, b) => getSellingScore(b.name) - getSellingScore(a.name));
                return sorted.slice(0, 6);
              })()).map((card, idx) => (
                <div key={idx} style={{
                  background: C.bgSecondary, 
                  borderRadius: isMobile ? "14px" : "18px", 
                  border: `1px solid ${C.border}`,
                  padding: isMobile ? "10px 8px" : "12px", 
                  display: "flex", 
                  flexDirection: "column", 
                  justifyContent: "space-between",
                  gap: isMobile ? "8px" : "12px",
                  transition: "all 0.2s ease", 
                  cursor: "pointer",
                  height: isMobile ? "175px" : "205px",
                  boxSizing: "border-box"
                }}
                onClick={() => {
                  const cardSlug = card.slug || card.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
                  navigate(`/products/credit-card/${cardSlug}`);
                }}
                onMouseEnter={(e) => e.currentTarget.style.borderColor = C.teal}
                onMouseLeave={(e) => e.currentTarget.style.borderColor = C.border}
                >
                  {/* Visual Card Image with Most Selling Badge */}
                  <div style={{
                    position: "relative",
                    height: isMobile ? "75px" : "95px",
                    borderRadius: isMobile ? "10px" : "12px",
                    overflow: "hidden",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
                    background: C.bgSecondary,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "4px",
                    flexShrink: 0
                  }}>
                    {idx < 2 && (
                      <span style={{
                        position: "absolute",
                        top: "4px",
                        left: "4px",
                        background: "linear-gradient(135deg, #EF4444 0%, #DC2626 100%)",
                        color: "#FFFFFF",
                        fontSize: "8.5px",
                        fontWeight: 800,
                        padding: "2px 6px",
                        borderRadius: "6px",
                        boxShadow: "0 2px 4px rgba(220, 38, 38, 0.3)",
                        zIndex: 2,
                        letterSpacing: "0.2px",
                        textTransform: "uppercase"
                      }}>
                        Most Selling
                      </span>
                    )}
                    <img 
                      src={card.image} 
                      alt={card.name} 
                      style={{ 
                        width: "100%", 
                        height: "100%", 
                        objectFit: "contain",
                        transition: "transform 0.3s"
                      }} 
                      onMouseEnter={(e) => e.target.style.transform = "scale(1.05)"}
                      onMouseLeave={(e) => e.target.style.transform = "scale(1)"}
                    />
                  </div>

                  {/* Details */}
                  <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between" }}>
                    <div>
                      <h3 style={{ 
                        margin: "0", 
                        fontSize: isMobile ? "11.5px" : "13px", 
                        fontWeight: 800, 
                        color: C.text, 
                        lineHeight: 1.25,
                        height: isMobile ? "28px" : "32px",
                        overflow: "hidden",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                        wordBreak: "break-word",
                        textAlign: "center"
                      }}>
                        {card.name}
                      </h3>
                    </div>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        const cardDetails = {
                          cardName: card.name,
                          bankName: card.bank,
                          bankId: card.bank.toLowerCase().replace(/[^a-z]/g, ''),
                          product: card.product
                        };
                        resolveAndApply(card.product?.id || card.name, {
                          onInternalForm: () => setVerifyCard(cardDetails),
                          onExternalUrl: (applyLink) => setVerifyCard({ ...cardDetails, applyLink })
                        });
                      }}
                      style={{
                        width: "100%", 
                        background: `${C.teal}15`, 
                        color: C.teal, 
                        border: `1px solid ${C.teal}`,
                        padding: isMobile ? "5px 0" : "6px 0", 
                        borderRadius: isMobile ? "6px" : "8px", 
                        fontSize: isMobile ? "10.5px" : "11px", 
                        fontWeight: 800, 
                        cursor: "pointer",
                        transition: "all 0.2s",
                        marginTop: "auto"
                      }}
                      onMouseEnter={(e) => { e.target.style.background = C.teal; e.target.style.color = "#fff"; }}
                      onMouseLeave={(e) => { e.target.style.background = `${C.teal}15`; e.target.style.color = C.teal; }}
                    >
                      {t('popularCardsList.applyNow', 'Apply Now')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* ── SECTION 4: Popular Credit Card Banks ── */}
        <Section title={t('sections.popularBanks')} C={C}>
          <ResponsiveGrid C={C} items={creditCardBanks.filter(isCreditCardBank)} onSeeMore={() => navigate("/credit-cards")} onItemClick={handleItemClick} />
        </Section>

        {/* ── SECTION 5: Loans ── */}
        {settings.section_visibility_attractive_cards !== "hide" && (
          <Section 
            title={t('sections.loans')} 
            viewAllLabel={t('home.seeAll', 'See All')}
            onViewAll={() => navigate("/loans")}
            C={C}
          >
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(4, 1fr)" : "repeat(6, 1fr)", gap: "10px" }}>
              {((isMobile && getSectionItems("loans", loansData).length > 8) ? getSectionItems("loans", loansData).slice(0, 7) : getSectionItems("loans", loansData)).map((item, idx) => (
                <div key={idx}
                  onClick={() => {
                    const key = mapToCategoryKey(item);
                    if (key) navigate(`/category/${key}`);
                    else handleBottomNavClick("loans");
                  }}
                  style={{
                    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                    background: C.bgSecondary, padding: isMobile ? "10px 4px" : "16px 8px", borderRadius: "12px",
                    border: `1px solid ${C.border}`, textAlign: "center", gap: isMobile ? "4px" : "8px", cursor: "pointer",
                    transition: "all 0.2s"
                  }}
                  onMouseEnter={e => e.currentTarget.style.borderColor = C.teal}
                  onMouseLeave={e => e.currentTarget.style.borderColor = C.border}
                >
                  <div style={{ color: C.teal, fontSize: isMobile ? "18px" : "22px" }}>{item.icon}</div>
                  <div style={{ fontSize: isMobile ? "10px" : "12px", fontWeight: 700, color: C.text, lineHeight: 1.2 }}>
                    {t('loansList.' + item.label.toLowerCase().replace(/[^a-z0-9]/g, ''), item.label)}
                  </div>
                </div>
              ))}
              {isMobile && getSectionItems("loans", loansData).length > 8 && (
                <div
                  onClick={() => handleBottomNavClick("loans")}
                  style={{
                    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                    background: C.bgSecondary, padding: "10px 4px", borderRadius: "12px",
                    border: `1px solid ${C.border}`, textAlign: "center", gap: "4px", cursor: "pointer",
                    transition: "all 0.2s"
                  }}
                  onMouseEnter={e => e.currentTarget.style.borderColor = C.teal}
                  onMouseLeave={e => e.currentTarget.style.borderColor = C.border}
                >
                  <div style={{ color: C.teal, fontSize: "18px" }}><FaChevronRight /></div>
                  <div style={{ fontSize: "10px", fontWeight: 700, color: C.text, lineHeight: 1.2 }}>
                    {t('home.seeMore', 'See More')}
                  </div>
                </div>
              )}
            </div>
          </Section>
        )}

        {/* ── SECTION 6: Insurance ── */}
        {settings.section_visibility_insurance !== "hide" && (
          <Section title={t('sections.insurance')} C={C}>
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(4, 1fr)", gap: "10px" }}>
              {getSectionItems("insurance", insuranceData).map((item, idx) => (
                <div key={idx}
                  onClick={() => {
                    const key = mapToCategoryKey(item);
                    if (key) navigate(`/category/${key}`);
                    else handleBottomNavClick("insurance");
                  }}
                  style={{
                    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                    background: C.bgSecondary, padding: "16px 8px", borderRadius: "12px",
                    border: `1px solid ${C.border}`, textAlign: "center", gap: "8px", cursor: "pointer",
                    transition: "all 0.2s"
                  }}
                  onMouseEnter={e => e.currentTarget.style.borderColor = C.teal}
                  onMouseLeave={e => e.currentTarget.style.borderColor = C.border}
                >
                  <div style={{ color: C.teal, fontSize: "22px" }}>{item.icon}</div>
                  <div style={{ fontSize: "12px", fontWeight: 700, color: C.text, lineHeight: 1.2 }}>{t('insuranceList.' + item.label.toLowerCase().replace(/[^a-z0-9]/g, ''), item.label)}</div>
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* ── SECTION 7: Business Services ── */}
        {settings.section_visibility_recharge !== "hide" && (
          <Section title={t('sections.businessServices')} C={C}>
            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(4, 1fr)" : "repeat(8, 1fr)", gap: "10px" }}>
              {getSectionItems("recharge", servicesData).map((item, idx) => (
                <div key={idx}
                  onClick={() => {
                    const key = mapToCategoryKey(item);
                    if (key) navigate(`/category/${key}`);
                    else handleBottomNavClick("services");
                  }}
                  style={{
                    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                    background: C.bgSecondary, padding: "14px 6px", borderRadius: "12px",
                    border: `1px solid ${C.border}`, textAlign: "center", gap: "6px", cursor: "pointer",
                    transition: "all 0.2s"
                  }}
                  onMouseEnter={e => e.currentTarget.style.borderColor = C.teal}
                  onMouseLeave={e => e.currentTarget.style.borderColor = C.border}
                >
                  <div style={{ color: C.teal, fontSize: "20px" }}>{item.icon}</div>
                  <div style={{ fontSize: "11px", fontWeight: 700, color: C.text, lineHeight: 1.2 }}>{t('servicesList.' + item.label.toLowerCase().replace(/[^a-z0-9]/g, ''), item.label)}</div>
                </div>
              ))}
            </div>
          </Section>
        )}



        {/* ── SECTION 9: Partner Banks (Logo strip) ── */}
        <Section title={t('sections.partnerBanks')} C={C}>
          <style>{`
            @keyframes bank-ticker-scroll {
              0% { transform: translateX(0); }
              100% { transform: translateX(-50%); }
            }
            .bank-ticker-wrap {
              display: flex; gap: 16px; width: max-content;
              animation: bank-ticker-scroll 25s linear infinite;
            }
          `}</style>
          <div style={{
            overflow: "hidden", width: "100%", padding: "12px 0", position: "relative", display: "flex",
            maskImage: "linear-gradient(to right, transparent, white 10%, white 90%, transparent)",
            WebkitMaskImage: "linear-gradient(to right, transparent, white 10%, white 90%, transparent)"
          }}>
            <div className="bank-ticker-wrap">
              {(() => {
                const tickerBanks = dynamicBanks.length > 0
                  ? (Array.isArray(dynamicBanks) ? dynamicBanks : []).filter(b => b.image || b.logo_url).map(b => ({ id: b.id, name: b.label || b.name, logo: b.image || b.logo_url }))
                  : trustBanks;
                return [...tickerBanks, ...tickerBanks];
              })().map((bank, idx) => (
                <div key={`${bank.id}-${idx}`} 
                  onClick={() => handleTrustBankClick(bank.id)}
                  style={{
                    background: C.bgSecondary, border: `1px solid ${C.border}`,
                    borderRadius: "12px", padding: "8px 16px", display: "flex",
                    alignItems: "center", justifyContent: "center", height: "45px",
                    width: "120px", cursor: "pointer", transition: "all 0.2s ease",
                    boxShadow: "0 2px 8px rgba(0,0,0,0.02)"
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.borderColor = C.teal}
                  onMouseLeave={(e) => e.currentTarget.style.borderColor = C.border}
                >
                  <img 
                    src={bank.logo} 
                    alt={bank.name} 
                    loading="lazy"
                    decoding="async"
                    width={100}
                    height={35}
                    style={{ 
                      maxWidth: "100%", 
                      maxHeight: "100%", 
                      objectFit: "contain",
                      filter: C.text === '#fff' ? 'brightness(1.2)' : 'none'
                    }} 
                  />
                </div>
              ))}
            </div>
          </div>
        </Section>


        {/* ── FAQ ── */}
        <div style={{ marginBottom: isMobile ? "20px" : "32px" }}>
          <FaqAccordion categories={['general', 'credit-cards', 'loans', 'insurance']} title="Frequently Asked Questions" />
        </div>

        {/* ── MODERN FOOTER ── */}
        <LazyRenderOnScroll minHeight={380} rootMargin="300px">
        {(() => {
          const isDark = C?.isDark || C?.bg === '#0A0F0D' || C?.bg === '#000000';
          const footerBg = isDark ? "#063F38" : (C?.bgSecondary || "#E8F7EF");
          const textColor = isDark ? "#ffffff" : (C?.text || "#101828");
          const accentColor = C?.teal || (isDark ? "#00D4AA" : "#008A60");
          const subTextColor = isDark ? "rgba(255, 255, 255, 0.85)" : (C?.textMid || "#475569");
          const borderColor = isDark ? "rgba(255, 255, 255, 0.15)" : (C?.border || "#E3EBE8");
          const btnBg = C?.teal || (isDark ? "#00D4AA" : "#008A60");
          const btnText = "#ffffff";
          const iconBg = isDark ? "rgba(255,255,255,0.15)" : "rgba(0, 138, 96, 0.10)";

          return (
            <div style={{ 
              marginTop: isMobile ? "24px" : "32px", 
              padding: isMobile ? (window.innerWidth < 480 ? "24px 16px" : "32px 20px") : "48px 48px", 
              background: footerBg, color: textColor, borderRadius: "24px",
              border: `1px solid ${borderColor}`, transition: "background 0.3s, color 0.3s"
            }}>
              <div style={{
                display: "grid", 
                gridTemplateColumns: isMobile 
                  ? (window.innerWidth < 520 ? "1fr" : "repeat(2, 1fr)") 
                  : "2fr 1fr 1fr 1fr",
                gap: isMobile ? "28px" : "36px", 
                marginBottom: "32px"
              }}>
                <div style={{ gridColumn: isMobile ? (window.innerWidth < 520 ? "1" : "1 / -1") : "auto" }}>
                  <h2 style={{ margin: "0 0 4px 0", fontSize: "28px", fontWeight: 900, letterSpacing: "-0.5px", color: textColor }}>
                    GharKaPaisa
                  </h2>
                  <p style={{ margin: "0 0 12px 0", fontSize: "13px", fontWeight: 700, color: accentColor }}>
                    Financial Product Discovery & Application Platform
                  </p>
                  <p style={{ margin: "0 0 20px 0", fontSize: "13.5px", color: subTextColor, lineHeight: 1.5 }}>
                    {t('footer.desc', "India's trusted platform for Credit Cards, Loans, Insurance & Financial Services.")}
                  </p>
                  <div style={{ display: "flex", gap: "12px" }}>
                    {[FaFacebook, FaTwitter, FaInstagram, FaLinkedin, FaYoutube].map((Icon, i) => (
                      <div key={i} style={{ cursor: "pointer", color: textColor, background: iconBg, width: "36px", height: "36px", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <Icon size={16} />
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 style={{ margin: "0 0 16px 0", fontSize: "15px", fontWeight: 800, color: textColor }}>{t('footer.products', 'Products')}</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <span onClick={() => handleBottomNavClick("credit-cards")} style={{ fontSize: "13px", color: subTextColor, cursor: "pointer" }}>{t('footer.creditCards', 'Credit Cards')}</span>
                    <span onClick={() => handleBottomNavClick("loans")} style={{ fontSize: "13px", color: subTextColor, cursor: "pointer" }}>{t('footer.loans', 'Loans')}</span>
                    <span onClick={() => handleBottomNavClick("insurance")} style={{ fontSize: "13px", color: subTextColor, cursor: "pointer" }}>{t('footer.insurance', 'Insurance')}</span>
                  </div>
                </div>

                <div>
                  <h3 style={{ margin: "0 0 16px 0", fontSize: "15px", fontWeight: 800, color: textColor }}>{t('footer.contactUs', 'Contact Us')}</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "13px", color: subTextColor }}>
                    <span style={{ fontWeight: 700, color: textColor }}>Phone:</span>
                    <a href="tel:9270319438" style={{ color: subTextColor, textDecoration: "none" }}>9270319438</a>
                    <span style={{ fontWeight: 700, color: textColor, marginTop: "4px" }}>Email:</span>
                    <a href="mailto:support@gharkapaisa.in" style={{ color: subTextColor, textDecoration: "none" }}>support@gharkapaisa.in</a>
                    <span style={{ fontWeight: 700, color: textColor, marginTop: "4px" }}>Address:</span>
                    <span style={{ lineHeight: 1.4 }}>Rajnandini Tower Dighi, Pune 411015</span>
                  </div>
                </div>

                <div>
                  <h3 style={{ margin: "0 0 16px 0", fontSize: "15px", fontWeight: 800, color: textColor }}>Policies & Company</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <button 
                      onClick={() => navigate("/careers")} 
                      style={{ 
                        background: btnBg, 
                        color: btnText, 
                        border: "none", 
                        padding: "8px 16px", 
                        borderRadius: "10px", 
                        fontSize: "13px", 
                        fontWeight: 900, 
                        cursor: "pointer", 
                        width: "fit-content",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        boxShadow: `0 4px 12px ${btnBg}40`
                      }}
                    >
                      Careers / Jobs
                    </button>
                    <span onClick={() => navigate("/careers")} style={{ fontSize: "13px", color: subTextColor, cursor: "pointer" }}>Career Opportunities</span>
                    <span onClick={() => navigate("/terms-and-conditions")} style={{ fontSize: "13px", color: subTextColor, cursor: "pointer" }}>Terms & Conditions</span>
                    <span onClick={() => navigate("/privacy-policy")} style={{ fontSize: "13px", color: subTextColor, cursor: "pointer" }}>Privacy Policy</span>
                    <span onClick={() => navigate("/shipping-and-delivery-policy")} style={{ fontSize: "13px", color: subTextColor, cursor: "pointer" }}>Shipping & Delivery Policy</span>
                    <span onClick={() => navigate("/cancellation-and-refund-policy")} style={{ fontSize: "13px", color: subTextColor, cursor: "pointer" }}>Cancellation & Refund Policy</span>
                    <span onClick={() => navigate("/contact")} style={{ fontSize: "13px", color: subTextColor, cursor: "pointer" }}>Contact Us</span>
                  </div>
                </div>
              </div>

              {/* Quick Links Horizontal Strip */}
              <div style={{ borderTop: `1px solid ${borderColor}`, paddingTop: "16px", marginBottom: "16px", fontSize: "12px", color: subTextColor, display: "flex", flexWrap: "wrap", gap: "8px 12px", alignItems: "center", lineHeight: 1.6 }}>
                <span style={{ fontWeight: 700, color: textColor }}>Quick Links:</span>
                <span onClick={() => navigate("/")} style={{ cursor: "pointer", color: accentColor }}>Home</span> |
                <span onClick={() => navigate("/credit-cards")} style={{ cursor: "pointer", color: accentColor }}>Products</span> |
                <span onClick={() => navigate("/careers")} style={{ cursor: "pointer", color: accentColor, fontWeight: 800, textDecoration: "underline" }}>Career</span> |
                <span onClick={() => navigate("/contact")} style={{ cursor: "pointer", color: accentColor }}>Contact Us</span> |
                <span onClick={() => navigate("/terms-and-conditions")} style={{ cursor: "pointer", color: accentColor }}>Terms & Conditions</span> |
                <span onClick={() => navigate("/privacy-policy")} style={{ cursor: "pointer", color: accentColor }}>Privacy Policy</span> |
                <span onClick={() => navigate("/shipping-and-delivery-policy")} style={{ cursor: "pointer", color: accentColor }}>Shipping & Delivery Policy</span> |
                <span onClick={() => navigate("/cancellation-and-refund-policy")} style={{ cursor: "pointer", color: accentColor }}>Cancellation & Refund Policy</span>
              </div>

              <div style={{ borderTop: `1px solid ${borderColor}`, paddingTop: "16px", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", fontSize: "12px", color: subTextColor }}>
                <span>© {new Date().getFullYear()} GharKaPaisa Technologies. All Rights Reserved.</span>
              </div>
            </div>
          );
        })()}
        </LazyRenderOnScroll>


      </div>
      
      {verifyCard && (
        <React.Suspense fallback={null}>
          <CardApplyVerificationModal
            card={verifyCard}
            onClose={() => setVerifyCard(null)}
            C={C}
          />
        </React.Suspense>
      )}
      {selectedPopularCard && (
        <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: "rgba(0,0,0,0.6)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: "16px", backdropFilter: "blur(4px)" }}>
          <div style={{ background: C.card, width: "100%", maxWidth: "420px", borderRadius: "24px", padding: "24px", position: "relative", boxShadow: "0 20px 40px rgba(0,0,0,0.3)", color: C.text }}>
            <span onClick={() => setSelectedPopularCard(null)} style={{ position: "absolute", right: "20px", top: "20px", cursor: "pointer", color: C.textLight, background: C.bgSecondary, width: "32px", height: "32px", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "50%" }}>
              <FaTimes size={16} />
            </span>
            <div style={{ height: "140px", display: "flex", justifyContent: "center", marginBottom: "24px", padding: "10px", background: C.bgSecondary, borderRadius: "16px" }}>
              <img src={selectedPopularCard.image} alt={selectedPopularCard.name} style={{ height: "100%", objectFit: "contain", filter: "drop-shadow(0 10px 15px rgba(0,0,0,0.15))" }} />
            </div>
            <h3 style={{ margin: "0 0 8px 0", fontSize: "20px", fontWeight: 800 }}>{selectedPopularCard.name}</h3>
            <div style={{ display: "inline-block", background: `${C.teal}15`, color: C.teal, padding: "4px 10px", borderRadius: "8px", fontSize: "12px", fontWeight: 700, marginBottom: "16px" }}>
              {selectedPopularCard.bank}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "24px" }}>
              {(selectedPopularCard.features || []).slice(0, 3).map((feat, fi) => (
                <span key={fi} style={{
                  fontSize: "12px", fontWeight: 600, color: C.teal,
                  background: `${C.teal}12`, border: `1px solid ${C.teal}30`,
                  borderRadius: "8px", padding: "4px 10px", lineHeight: 1.4
                }}>{feat}</span>
              ))}
            </div>
            <button 
              onClick={() => {
                const cardDetails = {
                  cardName: selectedPopularCard.name,
                  bankName: selectedPopularCard.bank,
                  bankId: selectedPopularCard.bank.toLowerCase().replace(/[^a-z]/g, ''),
                  product: selectedPopularCard.product
                };
                resolveAndApply(selectedPopularCard.product?.id || selectedPopularCard.name, {
                  onInternalForm: () => setVerifyCard(cardDetails),
                  onExternalUrl: (applyLink) => setVerifyCard({ ...cardDetails, applyLink })
                });
                setSelectedPopularCard(null);
              }} 
              style={{ width: "100%", background: C.teal, color: "#fff", border: "none", padding: "14px", borderRadius: "12px", fontSize: "15px", fontWeight: 800, cursor: "pointer", display: "flex", justifyContent: "center", alignItems: "center", gap: "8px", boxShadow: `0 8px 16px ${C.teal}30` }}
            >
              <FaCheckCircle size={16} /> Apply Now
            </button>
          </div>
        </div>
      )}
    </div>
  </>
  );
}
