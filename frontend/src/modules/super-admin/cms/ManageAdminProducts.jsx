import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import api from "../../../services/api";
import { useTheme, makeS } from "../../../contexts/ThemeContext";
import { useActiveBanks } from "../../../contexts/BanksContext";
import { getCleanImageUrl } from "../../../utils/urlHelper";
import { getBankApplyLink } from "../../home/components/CreditCards/cardLinkHelper";
import InsuranceProductModal from "./InsuranceProductModal";
import { INSURANCE_TYPE_NAMES, formatRupees, getAllowedPolicyTypes } from "../../../utils/insuranceConfig";
import { 
  isFinanceProduct, 
  isBankProduct, 
  isCibilBankProduct, 
  getLoanEligibilityType,
  CIBIL_BANK_PRESET_PRODUCTS,
  CIBIL_FINANCE_PRESET_PRODUCTS,
  INCOME_BANK_PRESET_PRODUCTS,
  INCOME_FINANCE_PRESET_PRODUCTS,
  getFinanceDirectUrl
} from "../../../utils/personalLoanHelpers";
import { 
  MdAdd, MdSearch, MdEdit, MdDelete, MdVisibility,
  MdStar, MdCheckCircle, MdCancel, MdClose, MdFileUpload,
  MdCheck, MdHelpOutline, MdPreview, MdLink, MdContentCopy, MdOpenInNew, MdLaunch
} from "react-icons/md";

const CATEGORY_MAP = {
  credit_card: "Credit Cards",
  loc_eoc: "LOC/EOC",
  loans: "Loans",
  insurance: "Insurance",
  savings_account: "Savings Account",
  current_account: "Current Account",
  fixed_deposit: "Fixed Deposit",
  demat_account: "DEMAT Account",
  upi_credit: "UPI Credit",
  fastag: "FASTag",
  recharge: "Recharge & Bills",
  other: "Other Products"
};

const CARD_NETWORKS = ["Visa", "Mastercard", "RuPay", "American Express", "Diners Club"];
const CARD_VARIANTS = ["Classic", "Gold", "Platinum", "Signature", "World", "Infinite", "Select", "Privilege", "Metal"];
const BEST_FOR_OPTIONS = ["Cashback", "Travel", "Shopping", "Fuel", "Rewards", "Business", "Students", "Premium", "Golf", "Dining"];
const LOAN_PURPOSE_OPTIONS = [
  "Personal Needs", "Debt Consolidation", "Home Renovation", "Medical Emergency",
  "Wedding", "Travel", "Business Expansion", "Higher Education", "Instant Cash"
];
const DISBURSAL_TIME_OPTIONS = [
  "Instant (10 Seconds)", "Within 2 Hours", "Within 24 Hours", "24 - 48 Hours",
  "2 - 3 Working Days", "Same Day Disbursal"
];
const BADGE_OPTIONS = ["New", "Hot", "Editor's Choice", "Limited Offer", "Best Seller", "Popular"];

const DOCUMENT_OPTIONS = [
  "PAN Card", "Aadhaar Card", "Salary Slip", "ITR (Income Tax Return)",
  "Bank Statement", "Passport", "Driving License"
];

export default function ManageAdminProducts() {
  const { categorySlug } = useParams();
  const { C, isDark } = useTheme();
  const S = makeS(C);

  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' && window.innerWidth < 768);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const activeCategory = categorySlug || "credit_card";
  const categoryTitle = CATEGORY_MAP[activeCategory] || "Products";

  const [products, setProducts] = useState([]);
  const { activeBanks: banks } = useActiveBanks();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState({ show: false, message: '', type: 'success' });

  const triggerToast = (message, type = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => {
      setToast(prev => prev.message === message ? { show: false, message: '', type: 'success' } : prev);
    }, 3500);
  };

  // Filters State
  const [bankFilter, setBankFilter] = useState("All");
  const [typeFilter, setTypeFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [networkFilter, setNetworkFilter] = useState("All");
  const [feeFilter, setFeeFilter] = useState("All");
  const [loanAllocationFilter, setLoanAllocationFilter] = useState("All");

  const [page, setPage] = useState(1);
  const itemsPerPage = 25;

  // Reset page to 1 on filter changes
  useEffect(() => {
    setPage(1);
  }, [activeCategory, search, bankFilter, typeFilter, statusFilter, networkFilter, feeFilter, loanAllocationFilter]);

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalTab, setModalTab] = useState("basic"); // basic, fees, benefits, documents, marketing, seo, preview

  // File Upload State
  const [cardImageFile, setCardImageFile] = useState(null);

  // Form State
  const [form, setForm] = useState({
    name: "",
    bank_id: "",
    category: activeCategory,
    sub_category: activeCategory === 'loc_eoc' ? 'LOC' : activeCategory === 'loans' ? 'Personal Loan' : activeCategory === 'insurance' ? 'Health Insurance' : 'Core Cards',
    description: "",
    image_url: "",
    status: "Active",
    is_active: true,

    // Personal Loan Specific Allocation
    loan_type: "cibil", // "cibil" | "income"
    provider_type: "bank", // "bank" | "finance"

    // Loan Specific Fields
    min_amount: "",
    max_amount: "",
    time_period: "",
    disbursal_time: "",
    foreclosure_charges: "",

    // Card Specifics
    card_network: "Visa",
    card_variant: "Platinum",
    is_lifetime_free: false,
    best_for: "Cashback",
    welcome_benefits: "₹500 Gift Voucher on first transaction",

    // Fees
    joining_fee: "₹0",
    annual_fee: "₹500 (Waived on ₹50,000 spend)",
    interest_rate: "3.5% p.m.",
    processing_fee: "",

    // Eligibility
    min_age: 21,
    max_age: 60,
    min_income: 25000,
    cibil_required: 750,

    // Benefits
    features: ["5% Cashback on top merchants", "1% Fuel Surcharge Waiver", "4 Complimentary Lounge Access"],
    benefits: [
      { title: "Cashback Rewards", description: "Earn up to 5% cashback on online shopping" },
      { title: "Lounge Visits", description: "4 free domestic airport lounge passes per year" }
    ],
    compare_reward_rate: "5% Cashback",
    compare_lounge: "4 Visits/Year",

    // Documents & FAQs
    required_documents: ["PAN Card", "Aadhaar Card", "Salary Slip"],
    faqs: [
      { question: "What is the annual fee for this card?", answer: "The annual fee is ₹500, which is waived on spending ₹50,000 in a year." }
    ],

    // Marketing & Badges
    show_on_website: true,
    show_in_partner: true,
    is_featured: false,
    is_popular: false,
    is_recommended: false,
    is_trending: false,
    badge: "Hot",
    display_order: 1,

    // SEO
    meta_title: "",
    meta_description: "",
    slug: "",
    public_url: "",
    partner_url: "",
    button_text: "Apply Now",
    redirect_type: "new_tab"
  });

  // Fetch products
  const fetchProducts = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setErrorMsg("");
    try {
      const res = await api.get('/products', {
        params: {
          category: activeCategory === 'credit_card' ? '%card%' :
                    activeCategory === 'loans' ? '%loan%' :
                    activeCategory === 'insurance' ? '%insurance%' :
                    activeCategory === 'loc_eoc' ? 'loc_eoc' :
                    activeCategory,
          is_active: 'all',
          limit: 1000
        }
      });
      if (res.data?.success) {
        setProducts(res.data.data || []);
      }
    } catch (e) {
      console.error("[ManageAdminProducts] Fetch error:", e);
      setErrorMsg("Failed to fetch products list");
      triggerToast("Failed to fetch products list", "error");
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts(true);
  }, [activeCategory]);

  // Auto-generate slug when name changes if slug hasn't been manually edited
  const handleNameChange = (newName) => {
    const autoSlug = newName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    setForm(prev => ({
      ...prev,
      name: newName,
      slug: editItem ? prev.slug : autoSlug,
      meta_title: prev.meta_title || `${newName} - Apply Online | GharKaPaisa`
    }));
  };

  const parseJsonOrArray = (val) => {
    if (!val) return [];
    if (Array.isArray(val)) return val;
    if (typeof val === 'object') return [val];
    if (typeof val === 'string') {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) return parsed;
        if (typeof parsed === 'object' && parsed !== null) return [parsed];
        if (typeof parsed === 'string') return [parsed];
      } catch (e) {
        if (val.trim()) return val.split('\n').map(s => s.trim()).filter(Boolean);
      }
    }
    return [];
  };

  const isLoanCategory = activeCategory === 'loans' || form.category === 'loans' || form.category === 'personal_loan';
  const isPersonalLoan = isLoanCategory && form.sub_category === 'Personal Loan';

  const [seedingLoans, setSeedingLoans] = useState(false);

  const handleSeedCibilLoans = async () => {
    if (!window.confirm("Seed / provision all 10 canonical CIBIL Personal Loan products (3 Bank + 7 Finance)?")) return;
    setSeedingLoans(true);
    try {
      const res = await api.post('/products/seed-cibil-personal-loans');
      if (res.data?.success) {
        triggerToast("Successfully provisioned all 10 CIBIL Personal Loan products!", "success");
        fetchProducts();
      } else {
        triggerToast(res.data?.message || "Failed to seed CIBIL products", "error");
      }
    } catch (e) {
      triggerToast(e.response?.data?.message || "Failed to seed CIBIL products", "error");
    } finally {
      setSeedingLoans(false);
    }
  };

  const handleApplyPresetProduct = (preset) => {
    // Find matching bank id
    const matchedBank = banks.find(b => 
      (preset.bank_code && (b.short_code || '').toUpperCase() === preset.bank_code.toUpperCase()) ||
      (preset.bank_name && (b.name || '').toLowerCase().includes(preset.bank_name.toLowerCase())) ||
      (preset.name && (b.name || '').toLowerCase().includes(preset.name.toLowerCase()))
    );

    const autoSlug = preset.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

    setForm(prev => ({
      ...prev,
      name: preset.name,
      bank_id: matchedBank ? matchedBank.id : prev.bank_id,
      category: activeCategory === 'loans' ? 'loans' : 'personal_loan',
      sub_category: 'Personal Loan',
      loan_type: preset.loan_type,
      provider_type: preset.provider_type,
      description: preset.description,
      min_amount: preset.min_amount,
      max_amount: preset.max_amount,
      interest_rate: preset.interest_rate,
      annual_fee: preset.interest_rate,
      processing_fee: preset.processing_fee,
      joining_fee: preset.processing_fee,
      time_period: preset.time_period,
      disbursal_time: preset.disbursal_time,
      min_age: preset.min_age,
      max_age: preset.max_age,
      min_income: preset.min_income,
      cibil_required: preset.cibil_required,
      badge: preset.badge,
      features: preset.features,
      benefits: preset.features.map(f => ({ title: 'Key Feature', description: f })),
      slug: autoSlug,
      meta_title: `${preset.name} - Apply Online | GharKaPaisa`,
      meta_description: preset.description,
      public_url: preset.public_url || preset.partner_url || getBankApplyLink(preset.name, preset.bank_code || preset.bank_name, preset) || "",
      partner_url: preset.partner_url || getBankApplyLink(preset.name, preset.bank_code || preset.bank_name, preset) || "",
      show_on_website: true,
      show_in_partner: true,
      button_text: 'Apply Now',
      status: 'Active',
      is_active: true
    }));

    triggerToast(`Loaded template for "${preset.name}"! Bank set to ${matchedBank?.name || preset.bank_name}`, 'success');
  };

  const openAddModal = () => {
    setEditItem(null);
    setCardImageFile(null);
    const isLoans = activeCategory === 'loans';
    setForm({
      name: "",
      bank_id: banks[0]?.id || "",
      category: activeCategory,
      sub_category: activeCategory === 'loc_eoc' ? 'LOC' : isLoans ? 'Personal Loan' : activeCategory === 'insurance' ? 'Health Insurance' : 'Core Cards',
      description: "",
      image_url: "",
      status: "Active",
      is_active: true,

      // Personal Loan Specific Allocation
      loan_type: "cibil", // "cibil" | "income"
      provider_type: "bank", // "bank" | "finance"

      // Loan Specific Fields
      min_amount: isLoans ? "50000" : "",
      max_amount: isLoans ? "4000000" : "",
      time_period: isLoans ? "12 - 60 Months" : "",
      disbursal_time: isLoans ? "Instant (10 Seconds)" : "",
      foreclosure_charges: "",

      card_network: "Visa",
      card_variant: "Platinum",
      is_lifetime_free: false,
      best_for: isLoans ? "Personal Needs" : "Cashback",
      welcome_benefits: "",

      joining_fee: isLoans ? "" : "₹0",
      annual_fee: isLoans ? "" : "",
      interest_rate: isLoans ? "10.49% p.a." : "",
      processing_fee: isLoans ? "Up to 1.5% + GST" : "",

      min_age: 21,
      max_age: 60,
      min_income: isLoans ? 25000 : 25000,
      cibil_required: 750,

      features: isLoans
        ? ["Instant Disbursal directly to bank account", "Minimal documentation & quick verification", "Flexible repayment tenure up to 5 years"]
        : [],
      benefits: [],
      compare_reward_rate: isLoans ? "Instant 10-Sec Approval" : "",
      compare_lounge: isLoans ? "Up to ₹40 Lakhs" : "",

      required_documents: isLoans
        ? ["PAN Card", "Aadhaar Card", "Salary Slip", "Bank Statement"]
        : ["PAN Card", "Aadhaar Card"],
      faqs: [],

      show_on_website: true,
      show_in_partner: true,
      is_featured: false,
      is_popular: false,
      is_recommended: false,
      is_trending: false,
      badge: isLoans ? "Best Seller" : "",
      display_order: 1,

      meta_title: "",
      meta_description: "",
      slug: "",
      public_url: "",
      partner_url: "",
      button_text: "Apply Now",
      redirect_type: "new_tab"
    });
    setModalTab("basic");
    setModalOpen(true);
  };

  const openEditModal = async (item) => {
    setEditItem(item);
    setCardImageFile(null);
    if (activeCategory === 'insurance') { // has its own form, which loads the policy itself
      setModalOpen(true);
      return;
    }

    const buildFormFromItem = (prod) => {
      const fees = prod.fees || prod.fees_structure || {};
      let elig = prod.eligibility || prod.eligibility_criteria || {};
      if (typeof elig === 'string') {
        try { elig = JSON.parse(elig); } catch (e) { elig = {}; }
      }
      if (!elig || typeof elig !== 'object') elig = {};

      const compare = prod.compare || prod.compare_specs || {};
      const vis = prod.visibility || {};
      const seo = prod.seo_metadata || {};

      let featuresArr = parseJsonOrArray(prod.features_list);
      if (!featuresArr.length) featuresArr = parseJsonOrArray(prod.features);
      if (!featuresArr.length && Array.isArray(prod.structured_features)) {
        featuresArr = prod.structured_features.map(f => f.title || f.description || f);
      }

      let benefitsArr = parseJsonOrArray(prod.benefits_list);
      if (!benefitsArr.length) benefitsArr = parseJsonOrArray(prod.benefits);

      let docsArr = parseJsonOrArray(prod.required_documents);
      if (!docsArr.length) docsArr = parseJsonOrArray(prod.documents_required);
      if (!docsArr.length) docsArr = parseJsonOrArray(prod.documents);

      let faqsArr = Array.isArray(prod.faqs) ? prod.faqs : [];

      const isItemLoan = prod.category === 'loans' || prod.category === 'personal_loan' || activeCategory === 'loans';
      const parsedLoanType = prod.loan_type || elig.loan_type || (isCibilBankProduct(prod) ? 'cibil' : 'income');
      const parsedProviderType = prod.provider_type || elig.provider_type || (isFinanceProduct(prod) ? 'finance' : 'bank');

      return {
        name: prod.name || "",
        bank_id: prod.bank_id || "",
        category: prod.category || activeCategory,
        sub_category: prod.sub_category || (isItemLoan ? "Personal Loan" : "Core Cards"),
        description: prod.description || "",
        image_url: prod.image_url || "",
        status: prod.status || "Active",
        is_active: prod.is_active !== undefined ? prod.is_active : true,

        // Personal Loan Specific Allocation
        loan_type: parsedLoanType,
        provider_type: parsedProviderType,

        // Loan Specific Fields
        min_amount: elig.min_amount || prod.min_amount || "",
        max_amount: elig.max_amount || prod.max_amount || "",
        time_period: prod.time_period || elig.time_period || "",
        disbursal_time: elig.disbursal_time || prod.disbursal_time || "",
        foreclosure_charges: fees.foreclosure_charges || elig.foreclosure_charges || "",

        card_network: prod.card_network || "Visa",
        card_variant: prod.card_variant || "Platinum",
        is_lifetime_free: prod.is_lifetime_free !== undefined ? prod.is_lifetime_free : false,
        best_for: prod.best_for || (isItemLoan ? "Personal Needs" : "Cashback"),
        welcome_benefits: prod.welcome_benefits || "",

        joining_fee: fees.joining_fee || prod.joining_fee || "",
        annual_fee: fees.annual_fee || prod.annual_fee || prod.fees_charges || "",
        interest_rate: fees.interest_rate || prod.interest_rate || elig.interest_rate || "",
        processing_fee: prod.processing_fee || fees.processing_fee || elig.processing_fee || "",

        min_age: elig.min_age !== undefined ? elig.min_age : (prod.min_age !== undefined ? prod.min_age : 21),
        max_age: elig.max_age !== undefined ? elig.max_age : (prod.max_age !== undefined ? prod.max_age : 65),
        min_income: elig.min_income !== undefined ? elig.min_income : (prod.min_income !== undefined ? prod.min_income : 0),
        cibil_required: elig.cibil_required !== undefined ? elig.cibil_required : (prod.cibil_required !== undefined ? prod.cibil_required : 750),

        features: featuresArr,
        benefits: benefitsArr,
        compare_reward_rate: compare.reward_rate || prod.compare_reward_rate || "",
        compare_lounge: compare.lounge || prod.compare_lounge || "",

        required_documents: docsArr,
        faqs: faqsArr,

        show_on_website: vis.show_on_website !== undefined ? vis.show_on_website : (prod.public_visible !== undefined ? prod.public_visible : true),
        show_in_partner: vis.show_in_partner !== undefined ? vis.show_in_partner : (prod.partner_visible !== undefined ? prod.partner_visible : true),
        is_featured: vis.is_featured !== undefined ? vis.is_featured : (prod.featured || prod.is_featured || false),
        is_popular: vis.is_popular !== undefined ? vis.is_popular : (prod.is_popular || false),
        is_recommended: prod.is_recommended || false,
        is_trending: prod.is_trending || false,
        badge: prod.badge || "",
        display_order: prod.display_order || 1,

        meta_title: seo.meta_title || prod.seo_title || "",
        meta_description: seo.meta_description || prod.seo_description || "",
        slug: prod.slug || "",
        public_url: prod.public_url || prod.application_url || getBankApplyLink(prod.name, prod.bank_name || prod.bank_code || prod.bank_id) || "",
        partner_url: prod.partner_url || getBankApplyLink(prod.name, prod.bank_name || prod.bank_code || prod.bank_id) || "",
        button_text: prod.apply_button_text || "Apply Now",
        redirect_type: prod.redirect_type || "new_tab"
      };
    };

    setForm(buildFormFromItem(item));
    setModalTab("basic");
    setModalOpen(true);

    try {
      const res = await api.get(`/products/${item.id}`);
      if (res.data?.success && res.data.data) {
        setForm(buildFormFromItem(res.data.data));
      }
    } catch (e) {
      console.error("Error fetching full product details for edit:", e);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Are you sure you want to delete this product?")) return;
    try {
      const res = await api.delete(`/products/${id}`);
      if (res.data?.success) {
        triggerToast("Product deleted successfully!", "success");
        fetchProducts();
      } else {
        triggerToast(res.data?.message || "Failed to delete product", "error");
      }
    } catch (e) {
      triggerToast(e.response?.data?.message || "Failed to delete product", "error");
    }
  };

  const toggleStatus = async (item) => {
    const newStatus = item.status === "Active" ? "Inactive" : "Active";
    const newIsActive = newStatus === "Active";
    try {
      const res = await api.patch(`/products/${item.id}/status`, {
        id: item.id,
        status: newStatus,
        is_active: newIsActive
      });
      if (res.data?.success) {
        setProducts(products.map(p => p.id === item.id ? { ...p, status: newStatus, is_active: newIsActive } : p));
        triggerToast(`Product status updated to ${newStatus}`, "success");
      } else {
        triggerToast(res.data?.message || "Failed to update product status", "error");
      }
    } catch (e) {
      triggerToast(e.response?.data?.message || "Failed to toggle status", "error");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);

    try {
      const autoSlug = form.slug?.trim() || form.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      const isLoan = activeCategory === 'loans' || form.category === 'loans' || form.category === 'personal_loan';

      const eligibilityPayload = {
        min_age: parseInt(form.min_age) || null,
        max_age: parseInt(form.max_age) || null,
        min_income: parseFloat(form.min_income) || null,
        cibil_required: parseInt(form.cibil_required) || null,
        loan_type: form.loan_type,
        provider_type: form.provider_type,
        min_amount: form.min_amount || null,
        max_amount: form.max_amount || null,
        disbursal_time: form.disbursal_time || null,
        foreclosure_charges: form.foreclosure_charges || null,
        interest_rate: form.interest_rate || null,
        processing_fee: form.processing_fee || null
      };

      const payload = {
        name: form.name.trim(),
        bank_id: form.bank_id,
        category: activeCategory,
        sub_category: form.sub_category,
        description: form.description,
        image_url: form.image_url,
        status: form.status,
        is_active: form.status === "Active",

        // Loan Allocation & Fields
        loan_type: form.loan_type,
        provider_type: form.provider_type,
        time_period: form.time_period || null,
        processing_fee: form.processing_fee || null,
        interest_rate: form.interest_rate || null,
        eligibility: eligibilityPayload,

        // Card Specifics (only relevant if not loan)
        card_network: isLoan ? null : form.card_network,
        card_variant: isLoan ? null : form.card_variant,
        is_lifetime_free: isLoan ? false : form.is_lifetime_free,
        best_for: form.best_for,
        welcome_benefits: isLoan ? null : form.welcome_benefits,

        annual_fee: isLoan ? (form.interest_rate || null) : form.annual_fee,
        joining_fee: isLoan ? (form.processing_fee || null) : form.joining_fee,
        min_age: parseInt(form.min_age) || null,
        max_age: parseInt(form.max_age) || null,
        min_income: parseFloat(form.min_income) || null,

        features_list: form.features,
        features: form.features,
        benefits_list: form.benefits,
        required_documents: form.required_documents,

        compare_specs: {
          annual_fee: isLoan ? form.processing_fee : form.annual_fee,
          reward_rate: form.compare_reward_rate,
          lounge: form.compare_lounge,
        },

        visibility: {
          show_on_website: form.show_on_website,
          show_in_partner: form.show_in_partner,
          is_featured: form.is_featured,
          is_popular: form.is_popular
        },

        seo_metadata: {
          meta_title: form.meta_title || `${form.name} - Apply Online | GharKaPaisa`,
          meta_description: form.meta_description || form.description,
          slug: autoSlug
        },

        slug: autoSlug,
        badge: form.badge,
        display_order: parseInt(form.display_order) || 1,
        is_recommended: form.is_recommended,
        is_trending: form.is_trending,
        featured: form.is_featured,
        public_url: form.public_url,
        partner_url: form.partner_url,
        apply_button_text: form.button_text || 'Apply Now'
      };

      let res;
      if (cardImageFile) {
        const formData = new FormData();
        formData.append('image', cardImageFile);
        Object.keys(payload).forEach(key => {
          if (typeof payload[key] === 'object' && payload[key] !== null) {
            formData.append(key, JSON.stringify(payload[key]));
          } else if (payload[key] !== undefined && payload[key] !== null) {
            formData.append(key, payload[key]);
          }
        });
        if (editItem) {
          res = await api.put(`/products/${editItem.id}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
        } else {
          res = await api.post(`/products`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
        }
      } else {
        if (editItem) {
          res = await api.put(`/products/${editItem.id}`, payload);
        } else {
          res = await api.post(`/products`, payload);
        }
      }

      if (res.data?.success) {
        const productId = editItem ? editItem.id : res.data?.data?.id;
        // Save FAQs if any
        if (Array.isArray(form.faqs) && form.faqs.length > 0 && productId) {
          for (const f of form.faqs) {
            if (f.question && f.answer) {
              await api.post(`/products/${productId}/faqs`, {
                faq_id: f.id || undefined,
                question: f.question,
                answer: f.answer
              }).catch(() => {});
            }
          }
        }

        setModalOpen(false);
        triggerToast(editItem ? "Product updated successfully!" : "Product created successfully!", "success");
        fetchProducts();
      } else {
        triggerToast(res.data?.message || "Failed to save product.", "error");
      }
    } catch (e) {
      triggerToast(e.response?.data?.message || "Failed to save product.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedBank = banks.find(b => b.id === form.bank_id);

  // Compute Filtered Products
  const filteredProducts = (Array.isArray(products) ? products : []).filter(p => {
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      const matchName = p.name?.toLowerCase().includes(q);
      const matchBank = p.bank_name?.toLowerCase().includes(q);
      const matchSubCat = p.sub_category?.toLowerCase().includes(q);
      const matchDesc = p.description?.toLowerCase().includes(q);
      const matchBadge = p.badge?.toLowerCase().includes(q);
      const matchBestFor = p.best_for?.toLowerCase().includes(q);
      if (!matchName && !matchBank && !matchSubCat && !matchDesc && !matchBadge && !matchBestFor) return false;
    }
    if (bankFilter !== "All" && p.bank_id !== bankFilter) return false;
    if (typeFilter !== "All" && p.sub_category !== typeFilter) return false;
    const itemStatus = p.status || (p.is_active ? "Active" : "Inactive");
    if (statusFilter !== "All" && itemStatus !== statusFilter) return false;
    if (networkFilter !== "All" && p.card_network !== networkFilter) return false;
    if (feeFilter === "ltf" && !p.is_lifetime_free) return false;
    if (feeFilter === "paid" && p.is_lifetime_free) return false;
    if (activeCategory === 'loans' && loanAllocationFilter !== "All") {
      const pElig = getLoanEligibilityType(p);
      const pProv = isFinanceProduct(p) ? 'finance' : 'bank';
      const allocKey = `${pElig}_${pProv}`;
      if (loanAllocationFilter !== allocKey) return false;
    }
    return true;
  });

  const totalPages = Math.ceil(filteredProducts.length / itemsPerPage);
  const paginatedProducts = filteredProducts.slice((page - 1) * itemsPerPage, page * itemsPerPage);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', position: 'relative' }}>
      
      {/* TOAST NOTIFICATION (TOP RIGHT CORNER) */}
      {toast.show && (
        <div style={{
          position: 'fixed',
          top: '24px',
          right: '24px',
          zIndex: 100000,
          background: toast.type === 'success' ? '#3b82f6' : '#EF4444',
          color: '#FFFFFF',
          padding: '14px 22px',
          borderRadius: '12px',
          fontWeight: 700,
          fontSize: '14px',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          animation: 'slideInRight 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
          maxWidth: '420px',
          wordBreak: 'break-word'
        }}>
          <span style={{ fontSize: '16px', display: 'flex', alignItems: 'center' }}>
            {toast.type === 'success' ? <MdCheckCircle size={20} /> : <MdCancel size={20} />}
          </span>
          <span style={{ flex: 1 }}>{toast.message}</span>
          <button
            onClick={() => setToast({ show: false, message: '', type: 'success' })}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#FFFFFF',
              cursor: 'pointer',
              padding: '2px',
              display: 'flex',
              alignItems: 'center',
              opacity: 0.8
            }}
          >
            <MdClose size={18} />
          </button>
          <style>{`
            @keyframes slideInRight {
              from { transform: translateX(100%); opacity: 0; }
              to { transform: translateX(0); opacity: 1; }
            }
          `}</style>
        </div>
      )}
      
      {/* HEADER */}
      <div style={{
        background: C.card, borderRadius: '20px', padding: '20px 24px', border: `1px solid ${C.border}`,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h2 style={{ fontSize: '22px', fontWeight: 900, color: C.text, margin: 0 }}>
              {categoryTitle} Management
            </h2>
            <span style={{ fontSize: '12px', fontWeight: 800, padding: '4px 10px', borderRadius: '12px', background: `${C.teal}15`, color: C.teal }}>
              {filteredProducts.length} / {products.length} Records
            </span>
          </div>
          <p style={{ fontSize: '13px', color: C.textLight || '#64748B', margin: '4px 0 0' }}>
            {activeCategory === 'loans' 
              ? 'Create, allocate and manage loan products, tenure, interest rates and criteria' 
              : activeCategory === 'insurance'
                ? 'Create and manage insurance policies, policy types, sum assured, tenure and payout'
                : 'Create, edit and manage credit cards and product specifications dynamically'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {isLoanCategory && (
            <button
              type="button"
              onClick={handleSeedCibilLoans}
              disabled={seedingLoans}
              title="Automatically insert/ensure all 10 canonical CIBIL Personal Loan products (3 Bank + 7 Finance)"
              style={{
                padding: '10px 18px', borderRadius: '12px', border: 'none',
                background: 'linear-gradient(135deg, #0284C7, #0369A1)',
                color: '#FFFFFF', fontWeight: 800, fontSize: '13px', cursor: seedingLoans ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', gap: '6px',
                boxShadow: '0 4px 12px rgba(2, 132, 199, 0.25)',
                transition: 'all 0.2s'
              }}
            >
              <span>{seedingLoans ? '⏳ Provisioning...' : '⚡ Seed All 10 CIBIL Products'}</span>
            </button>
          )}

          <button
            onClick={openAddModal}
            style={{
              padding: '10px 20px', borderRadius: '12px', border: 'none',
              background: 'linear-gradient(135deg, #2563EB, #1D4ED8)', color: '#FFFFFF',
              fontWeight: 800, fontSize: '13.5px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px'
            }}
          >
            <MdAdd size={20} />
            <span>Add {categoryTitle}</span>
          </button>
        </div>
      </div>

      {/* SEARCH & FILTER CONTROLS */}
      <div style={{ background: C.card, borderRadius: '16px', padding: '16px', border: `1px solid ${C.border}`, display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <form onSubmit={(e) => e.preventDefault()} style={{ display: 'flex', gap: '12px' }}>
          <div style={{ flex: 1, position: 'relative' }}>
            <MdSearch size={20} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: C.textLight }} />
            <input
              type="text"
              placeholder={`Search ${categoryTitle} by name, bank, or benefits...`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ ...S.input, paddingLeft: '40px', height: '44px' }}
            />
          </div>
          <button type="submit" style={{ padding: '0 20px', borderRadius: '10px', border: 'none', background: C.teal, color: '#FFF', fontWeight: 800, cursor: 'pointer' }}>
            Search
          </button>
        </form>

        {/* MULTI-FILTER DROPDOWNS */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center', paddingTop: '10px', borderTop: `1px solid ${C.border}` }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: isMobile ? '1 1 calc(50% - 6px)' : 'none' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight }}>Bank / Institution</span>
            <select value={bankFilter} onChange={(e) => setBankFilter(e.target.value)} style={{ ...S.input, height: '42px', minWidth: isMobile ? '100%' : '150px', width: '100%', padding: '0 12px', fontSize: '13px', fontWeight: 700, borderRadius: '10px', boxSizing: 'border-box' }}>
              <option value="All">All Banks</option>
              {banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: isMobile ? '1 1 calc(50% - 6px)' : 'none' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight }}>
              {activeCategory === 'loc_eoc' ? 'Subcategory' : activeCategory === 'loans' ? 'Loan Subcategory' : 'Product Type'}
            </span>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ ...S.input, height: '42px', minWidth: isMobile ? '100%' : '150px', width: '100%', padding: '0 12px', fontSize: '13px', fontWeight: 700, borderRadius: '10px', boxSizing: 'border-box' }}>
              <option value="All">All {activeCategory === 'loc_eoc' ? 'Subcategories' : activeCategory === 'loans' ? 'Loan Types' : 'Product Types'}</option>
              {activeCategory === 'loc_eoc' ? (
                <>
                  <option value="LOC">LOC (Loan on Credit Card)</option>
                  <option value="EOC">EOC (Smart EMI on Credit Card)</option>
                </>
              ) : activeCategory === 'loans' ? (
                <>
                  <option value="Personal Loan">Personal Loan</option>
                  <option value="Home Loan">Home Loan</option>
                  <option value="Business Loan">Business Loan</option>
                  <option value="Instant Cash Loan">Instant Cash Loan</option>
                </>
              ) : activeCategory === 'insurance' ? (
                INSURANCE_TYPE_NAMES.map(name => <option key={name} value={name}>{name}</option>)
              ) : (
                <>
                  <option value="Core Cards">Core Cards</option>
                  <option value="Co-Branded Cards">Co-Branded Cards</option>
                  <option value="Secured Cards">Secured Cards</option>
                </>
              )}
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: isMobile ? '1 1 calc(50% - 6px)' : 'none' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight }}>Status</span>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ ...S.input, height: '42px', minWidth: isMobile ? '100%' : '140px', width: '100%', padding: '0 12px', fontSize: '13px', fontWeight: 700, borderRadius: '10px', boxSizing: 'border-box' }}>
              <option value="All">All Statuses</option>
              <option value="Active">Active Only</option>
              <option value="Inactive">Inactive Only</option>
            </select>
          </div>

          {activeCategory === 'loans' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: isMobile ? '1 1 calc(50% - 6px)' : 'none' }}>
              <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight }}>Personal Loan Allocation</span>
              <select value={loanAllocationFilter} onChange={(e) => setLoanAllocationFilter(e.target.value)} style={{ ...S.input, height: '42px', minWidth: isMobile ? '100%' : '180px', width: '100%', padding: '0 12px', fontSize: '13px', fontWeight: 700, borderRadius: '10px', boxSizing: 'border-box' }}>
                <option value="All">All Allocations</option>
                <option value="cibil_bank">CIBIL-Based • Bank</option>
                <option value="cibil_finance">CIBIL-Based • Finance</option>
                <option value="income_bank">Income-Based • Bank</option>
                <option value="income_finance">Income-Based • Finance</option>
              </select>
            </div>
          ) : activeCategory === 'insurance' ? null : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: isMobile ? '1 1 calc(50% - 6px)' : 'none' }}>
              <span style={{ fontSize: '11px', fontWeight: 800, color: C.textLight }}>Annual Fee</span>
              <select value={feeFilter} onChange={(e) => setFeeFilter(e.target.value)} style={{ ...S.input, height: '42px', minWidth: isMobile ? '100%' : '160px', width: '100%', padding: '0 12px', fontSize: '13px', fontWeight: 700, borderRadius: '10px', boxSizing: 'border-box' }}>
                <option value="All">All Fee Options</option>
                <option value="ltf">Lifetime Free Only</option>
                <option value="paid">Paid Annual Fee</option>
              </select>
            </div>
          )}

          {(bankFilter !== "All" || typeFilter !== "All" || statusFilter !== "All" || feeFilter !== "All" || loanAllocationFilter !== "All") && (
            <button
              onClick={() => {
                setBankFilter("All");
                setTypeFilter("All");
                setStatusFilter("All");
                setNetworkFilter("All");
                setFeeFilter("All");
                setLoanAllocationFilter("All");
              }}
              style={{ marginTop: '16px', padding: '8px 14px', background: '#EF444420', color: '#EF4444', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* PRODUCT LIST TABLE */}
      <div style={{ background: C.card, borderRadius: '20px', border: `1px solid ${C.border}`, overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
        {(() => {
          const isLocEoc = activeCategory === 'loc_eoc';
          const isLoans = activeCategory === 'loans';
          const isInsurancePage = activeCategory === 'insurance';
          const isLoanOrEmi = isLoans || isLocEoc || activeCategory === 'loan_on_credit_card' || activeCategory === 'smart_emi';
          return (
        <table style={{ width: '100%', minWidth: '950px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13.5px' }}>
          <thead>
            <tr style={{ background: isDark ? C.bgSecondary : '#F8FAFC', borderBottom: `1px solid ${C.border}` }}>
              <th style={{ padding: '14px 16px', fontWeight: 800 }}>Image</th>
              <th style={{ padding: '14px 16px', fontWeight: 800 }}>Product Name</th>
              <th style={{ padding: '14px 16px', fontWeight: 800 }}>{isInsurancePage ? 'Insurance Provider' : 'Bank / Institution'}</th>
              {isLoans ? (
                <>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>Subcategory</th>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>Allocation</th>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>Interest Rate</th>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>Tenure</th>
                </>
              ) : isLocEoc ? (
                <>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>Subcategory</th>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>Interest Rate</th>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>Tenure</th>
                </>
              ) : isLoanOrEmi ? (
                <>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>Interest Rate</th>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>Tenure</th>
                </>
              ) : (
                <>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>Type</th>
                  <th style={{ padding: '14px 16px', fontWeight: 800 }}>{isInsurancePage ? 'Policy Type / Payout' : 'Fee'}</th>
                </>
              )}
              <th style={{ padding: '14px 16px', fontWeight: 800 }}>Status</th>
              <th style={{ padding: '14px 16px', fontWeight: 800, textAlign: 'center' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={isLoans ? 9 : isLocEoc ? 8 : 7} style={{ padding: '30px', textAlign: 'center', color: C.textLight }}>Loading products...</td></tr>
            ) : filteredProducts.length === 0 ? (
              <tr><td colSpan={isLoans ? 9 : isLocEoc ? 8 : 7} style={{ padding: '30px', textAlign: 'center', color: C.textLight }}>No products match your selected filters. Click <strong>Reset Filters</strong> or add a new product!</td></tr>
            ) : (
              paginatedProducts.map(prod => (
                <tr key={prod.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={{ padding: '14px 16px' }}>
                    {(() => {
                      const imgSrc = getCleanImageUrl(prod.image_url || prod.logo || prod.image || prod.bank_logo);
                      return imgSrc ? (
                        <img
                          src={imgSrc}
                          alt={prod.name}
                          onError={(e) => {
                            if (prod.bank_logo && e.target.src !== getCleanImageUrl(prod.bank_logo)) {
                              e.target.src = getCleanImageUrl(prod.bank_logo);
                            } else {
                              e.target.onerror = null;
                              e.target.style.display = 'none';
                              if (e.target.nextSibling) e.target.nextSibling.style.display = 'inline-block';
                            }
                          }}
                          style={{ height: '36px', width: '56px', objectFit: 'contain', borderRadius: '6px' }}
                        />
                      ) : null;
                    })()}
                    <span style={{ fontSize: '20px', display: (prod.image_url || prod.logo || prod.image || prod.bank_logo) ? 'none' : 'inline-block' }}>{isLoanOrEmi ? '🏦' : '💳'}</span>
                  </td>
                  <td style={{ padding: '14px 16px', fontWeight: 800, color: C.text }}>
                    {prod.name}
                    {prod.badge && <span style={{ marginLeft: '8px', fontSize: '10px', padding: '2px 6px', background: '#F59E0B20', color: '#D97706', borderRadius: '4px', fontWeight: 800 }}>{prod.badge}</span>}
                  </td>
                  <td style={{ padding: '14px 16px', fontWeight: 700, color: C.teal }}>{(isInsurancePage && prod.insurance_provider) || prod.bank_name || 'Generic'}</td>
                  {isLoans ? (
                    <>
                      <td style={{ padding: '14px 16px', fontSize: '12px', fontWeight: 700 }}>
                        {prod.sub_category || 'Personal Loan'}
                      </td>
                      <td style={{ padding: '14px 16px' }}>
                        {prod.sub_category === 'Personal Loan' ? (() => {
                          const eligType = getLoanEligibilityType(prod);
                          const isFin = isFinanceProduct(prod);
                          const isCibil = eligType === 'cibil';
                          return (
                            <span style={{
                              padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800,
                              background: isCibil ? '#EFF6FF' : '#FDF2F8',
                              color: isCibil ? '#2563EB' : '#DB2777',
                              border: `1px solid ${isCibil ? '#BFDBFE' : '#FBCFE8'}`
                            }}>
                              {isCibil ? 'CIBIL' : 'Income'} • {isFin ? 'Finance' : 'Bank'}
                            </span>
                          );
                        })() : (
                          <span style={{ fontSize: '12px', color: '#64748b' }}>Standard</span>
                        )}
                      </td>
                      <td style={{ padding: '14px 16px', fontWeight: 700, color: '#6366F1' }}>{prod.interest_rate || '—'}</td>
                      <td style={{ padding: '14px 16px', fontSize: '12px', fontWeight: 700 }}>{prod.time_period || '—'}</td>
                    </>
                  ) : isLocEoc ? (
                    <>
                      <td style={{ padding: '14px 16px' }}>
                        <span style={{
                          padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800,
                          background: String(prod.sub_category || '').toUpperCase() === 'LOC' ? '#1e40af20' : '#2563EB20',
                          color: String(prod.sub_category || '').toUpperCase() === 'LOC' ? '#1e40af' : '#2563EB'
                        }}>
                          {String(prod.sub_category || '').toUpperCase() === 'LOC' ? 'LOC (Loan)' : 'EOC (Smart EMI)'}
                        </span>
                      </td>
                      <td style={{ padding: '14px 16px', fontWeight: 700, color: '#6366F1' }}>{prod.interest_rate || '—'}</td>
                      <td style={{ padding: '14px 16px', fontSize: '12px', fontWeight: 700 }}>{prod.time_period || '—'}</td>
                    </>
                  ) : isLoanOrEmi ? (
                    <>
                      <td style={{ padding: '14px 16px', fontWeight: 700, color: '#6366F1' }}>{prod.interest_rate || '—'}</td>
                      <td style={{ padding: '14px 16px', fontSize: '12px', fontWeight: 700 }}>{prod.time_period || '—'}</td>
                    </>
                  ) : isInsurancePage ? (
                    <>
                      <td style={{ padding: '14px 16px', fontSize: '12px', fontWeight: 700 }}>{prod.sub_category || '—'}</td>
                      <td style={{ padding: '14px 16px', fontSize: '12px', fontWeight: 700 }}>
                        {getAllowedPolicyTypes(prod).join(' / ') || <span style={{ color: '#EF4444' }}>Policy Type not set</span>}
                        <div style={{ color: '#10B981' }}>{formatRupees(prod.commission_value)}</div>
                      </td>
                    </>
                  ) : (
                    <>
                      <td style={{ padding: '14px 16px', fontSize: '12px', fontWeight: 700 }}>{prod.sub_category || 'Core Cards'}</td>
                      <td style={{ padding: '14px 16px', fontWeight: 700 }}>{prod.is_lifetime_free ? <span style={{ color: '#3b82f6' }}>Lifetime Free</span> : (prod.annual_fee || '₹500')}</td>
                    </>
                  )}
                  <td style={{ padding: '14px 16px' }}>
                    <button
                      onClick={() => toggleStatus(prod)}
                      style={{
                        padding: '4px 12px', borderRadius: '10px', fontSize: '11.5px', fontWeight: 800, border: 'none', cursor: 'pointer',
                        background: prod.status === 'Active' ? '#3b82f620' : '#EF444420',
                        color: prod.status === 'Active' ? '#3b82f6' : '#EF4444'
                      }}
                    >
                      {prod.status || (prod.is_active ? 'Active' : 'Inactive')}
                    </button>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                    <div style={{ display: 'flex', justifyContent: 'center', gap: '6px' }}>
                      <button onClick={() => openEditModal(prod)} title="Edit" style={{ padding: '6px 10px', background: `${C.teal}15`, color: C.teal, border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
                        <MdEdit size={16} />
                      </button>
                      <button onClick={() => handleDelete(prod.id)} title="Delete" style={{ padding: '6px 10px', background: '#EF444415', color: '#EF4444', border: 'none', borderRadius: '6px', cursor: 'pointer' }}>
                        <MdDelete size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
          );
        })()}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "12px", marginTop: "16px" }}>
          <button 
            disabled={page <= 1} 
            onClick={() => setPage(page - 1)} 
            style={{ 
              padding: '8px 16px', 
              borderRadius: '8px', 
              border: `1px solid ${C.border}`, 
              background: C.card, 
              color: C.text, 
              fontWeight: 700, 
              fontSize: '13px', 
              opacity: page <= 1 ? 0.5 : 1, 
              cursor: page <= 1 ? 'not-allowed' : 'pointer' 
            }}
          >
            ← Previous
          </button>
          <span style={{ fontSize: "14px", fontWeight: 600, color: C.textLight }}>Page {page} of {totalPages}</span>
          <button 
            disabled={page >= totalPages} 
            onClick={() => setPage(page + 1)} 
            style={{ 
              padding: '8px 16px', 
              borderRadius: '8px', 
              border: `1px solid ${C.border}`, 
              background: C.card, 
              color: C.text, 
              fontWeight: 700, 
              fontSize: '13px', 
              opacity: page >= totalPages ? 0.5 : 1, 
              cursor: page >= totalPages ? 'not-allowed' : 'pointer' 
            }}
          >
            Next →
          </button>
        </div>
      )}

      {modalOpen && activeCategory === 'insurance' && (
        <InsuranceProductModal
          item={editItem}
          onClose={() => setModalOpen(false)}
          onSaved={() => { setModalOpen(false); fetchProducts(); }}
          notify={triggerToast}
          C={C}
          S={S}
          isMobile={isMobile}
        />
      )}

      {/* ── REDESIGNED 7-TAB PRODUCT MODAL ── */}
      {modalOpen && activeCategory !== 'insurance' && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: C.card, borderRadius: '24px', padding: '28px', maxWidth: '850px', width: '100%', maxHeight: '90vh', overflowY: 'auto', border: `1px solid ${C.border}`, boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 900, color: C.text, margin: 0 }}>
                {editItem ? `Edit ${form.name}` : `Add New ${categoryTitle}`}
              </h3>
              <button onClick={() => setModalOpen(false)} style={{ background: 'transparent', border: 'none', color: C.textLight, cursor: 'pointer' }}>
                <MdClose size={24} />
              </button>
            </div>

            {/* TAB STRIP */}
            <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '10px', borderBottom: `1px solid ${C.border}`, marginBottom: '20px' }}>
              {[
                { id: 'basic', label: '1. Basic Info' },
                { id: 'fees', label: isLoanCategory ? '2. Interest & Criteria' : '2. Fees & Eligibility' },
                { id: 'benefits', label: isLoanCategory ? '3. Loan Features' : '3. Benefits' },
                { id: 'documents', label: '4. Docs & FAQs' },
                { id: 'marketing', label: isLoanCategory ? '5. Loan Links & Badges 🔗' : '5. Marketing & Links 🔗' },
                { id: 'seo', label: '6. SEO' },
                { id: 'preview', label: '7. Live Preview 👁️' }
              ].map(t => (
                <button
                  key={t.id}
                  onClick={() => setModalTab(t.id)}
                  style={{
                    padding: '8px 16px', borderRadius: '10px', border: 'none',
                    background: modalTab === t.id ? C.teal : (isDark ? '#334155' : '#F1F5F9'),
                    color: modalTab === t.id ? '#FFF' : C.text,
                    fontWeight: 800, fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap',
                    transition: 'all 0.2s'
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              
              {/* TAB 1: BASIC INFO */}
              {modalTab === 'basic' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                  <div>
                    <label style={S.label}>Product Name *</label>
                    <input
                      type="text"
                      required
                      placeholder={isLoanCategory ? "e.g. HDFC PL (10sec) or IndusInd Bank VPL" : "e.g. HDFC Regalia Gold"}
                      value={form.name}
                      onChange={(e) => handleNameChange(e.target.value)}
                      style={{ ...S.input, height: '42px' }}
                    />
                  </div>

                  <div>
                    <label style={S.label}>{isLoanCategory ? "Issuing Bank / Institution *" : "Issuing Bank *"}</label>
                    <select
                      required
                      value={form.bank_id}
                      onChange={(e) => setForm({ ...form, bank_id: e.target.value })}
                      style={{ ...S.input, height: '42px', fontWeight: 700 }}
                    >
                      <option value="">-- Select Bank / Institution --</option>
                      {banks.map(b => <option key={b.id} value={b.id}>{b.name} ({b.short_code})</option>)}
                    </select>
                  </div>

                  <div>
                    <label style={S.label}>Status *</label>
                    <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} style={{ ...S.input, height: '42px', fontWeight: 700 }}>
                      <option value="Active">Active</option>
                      <option value="Inactive">Inactive</option>
                    </select>
                  </div>

                  <div>
                    <label style={S.label}>{activeCategory === 'loans' ? 'Loan Sub-Category *' : activeCategory === 'insurance' ? 'Insurance Type *' : activeCategory === 'loc_eoc' ? 'LOC / EOC Subcategory *' : 'Credit Card Type *'}</label>
                    <select
                      required
                      value={form.sub_category}
                      onChange={(e) => setForm({ ...form, sub_category: e.target.value })}
                      style={{ ...S.input, height: '42px', fontWeight: 700 }}
                    >
                      {activeCategory === 'loc_eoc' ? (
                        <>
                          <option value="LOC">LOC (Loan on Credit Card)</option>
                          <option value="EOC">EOC (Smart EMI on Credit Card)</option>
                        </>
                      ) : activeCategory === 'loans' ? (
                        <>
                          <option value="Personal Loan">Personal Loan</option>
                          <option value="Home Loan">Home Loan</option>
                          <option value="Business Loan">Business Loan</option>
                          <option value="Instant Cash Loan">Instant Cash Loan</option>
                        </>
                      ) : activeCategory === 'insurance' ? (
                        <>
                          <option value="Health Insurance">Health Insurance</option>
                          <option value="Motor Insurance">Motor Insurance</option>
                          <option value="Life Insurance">Life Insurance</option>
                          <option value="Term Insurance">Term Insurance</option>
                        </>
                      ) : (
                        <>
                          <option value="Core Cards">Core Card</option>
                          <option value="Co-Branded Cards">Co-Branded Card</option>
                          <option value="Secured Cards">Secured Card</option>
                        </>
                      )}
                    </select>
                  </div>

                  {/* PERSONAL LOAN CLASSIFICATION & ALLOCATION BOX */}
                  {isPersonalLoan && (
                    <div style={{
                      gridColumn: 'span 2',
                      background: isDark ? '#1e293b' : '#F0F9FF',
                      border: `1.5px solid ${isDark ? '#3b82f6' : '#0284C7'}`,
                      borderRadius: '14px',
                      padding: '16px 18px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '14px'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '20px' }}>🎯</span>
                        <div>
                          <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 900, color: isDark ? '#38BDF8' : '#0369A1' }}>
                            Personal Loan Classification & Section Allocation
                          </h4>
                          <p style={{ margin: '2px 0 0', fontSize: '12px', color: isDark ? '#94A3B8' : '#0284C7', fontWeight: 600 }}>
                            Specify loan eligibility basis and allocate this product to Bank or Finance section
                          </p>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        {/* Field 1: Which Type Loan (CIBIL-Based vs Income-Based) */}
                        <div>
                          <label style={{ ...S.label, fontWeight: 900, color: isDark ? '#E2E8F0' : '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span>Which Type Loan? (Eligibility Type) *</span>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: isDark ? '#94A3B8' : '#64748B' }}>
                              (Choose CIBIL-based or Income-based)
                            </span>
                          </label>
                          <select
                            value={form.loan_type}
                            onChange={(e) => setForm({ ...form, loan_type: e.target.value })}
                            style={{ ...S.input, height: '42px', fontWeight: 800, borderColor: '#0284C7', background: isDark ? '#0f172a' : '#FFFFFF' }}
                          >
                            <option value="cibil">1. Cibil based (Credit Score & Pre-Approved)</option>
                            <option value="income">2. Income based (Salary Slip & ITR Proof)</option>
                          </select>
                          <span style={{ fontSize: '11.5px', color: isDark ? '#94A3B8' : '#475569', marginTop: '4px', display: 'block', fontWeight: 600 }}>
                            {form.loan_type === 'cibil' 
                              ? '✓ Allocates to: Stage 1 → CIBIL-Based Personal Loan' 
                              : '✓ Allocates to: Stage 1 → Income-Based Personal Loan'}
                          </span>
                        </div>

                        {/* Field 2: Bank vs Finance Allocation (Below side) */}
                        <div>
                          <label style={{ ...S.label, fontWeight: 900, color: isDark ? '#E2E8F0' : '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span>Product Allocation (Provider Type) *</span>
                            <span style={{ fontSize: '11px', fontWeight: 600, color: isDark ? '#94A3B8' : '#64748B' }}>
                              (Choose Bank or Finance)
                            </span>
                          </label>
                          <select
                            value={form.provider_type}
                            onChange={(e) => setForm({ ...form, provider_type: e.target.value })}
                            style={{ ...S.input, height: '42px', fontWeight: 800, borderColor: '#0284C7', background: isDark ? '#0f172a' : '#FFFFFF' }}
                          >
                            <option value="bank">1. bank (Commercial Bank Partner)</option>
                            <option value="finance">2. finance (NBFC / Digital Lending Partner)</option>
                          </select>
                          <span style={{ fontSize: '11.5px', color: isDark ? '#94A3B8' : '#475569', marginTop: '4px', display: 'block', fontWeight: 600 }}>
                            {form.provider_type === 'bank' 
                              ? `✓ Product allocates to: ${form.loan_type === 'cibil' ? 'CIBIL-Based' : 'Income-Based'} → Bank Section` 
                              : `✓ Product allocates to: ${form.loan_type === 'cibil' ? 'CIBIL-Based' : 'Income-Based'} → Finance Section`}
                          </span>
                        </div>

                        {/* PRESET PRODUCT QUICK-FILL TEMPLATES */}
                        {form.loan_type === 'cibil' && form.provider_type === 'bank' && (
                          <div style={{
                            padding: '12px 14px',
                            background: isDark ? '#0f172a' : '#FFFFFF',
                            border: `1.5px dashed ${isDark ? '#38bdf8' : '#0284c7'}`,
                            borderRadius: '12px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                              <span style={{ fontSize: '12px', fontWeight: 900, color: isDark ? '#38BDF8' : '#0369A1' }}>
                                ⚡ Click to Pre-fill & Add CIBIL Bank Product (3 designated products):
                              </span>
                              <span style={{ fontSize: '11px', color: isDark ? '#94A3B8' : '#64748B', fontWeight: 600 }}>
                                Auto-fills name, bank, criteria & specs
                              </span>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                              {CIBIL_BANK_PRESET_PRODUCTS.map((prod, idx) => {
                                const isCurrent = form.name.toLowerCase() === prod.name.toLowerCase();
                                return (
                                  <button
                                    type="button"
                                    key={prod.name}
                                    onClick={() => handleApplyPresetProduct(prod)}
                                    style={{
                                      padding: '10px 12px',
                                      borderRadius: '10px',
                                      border: isCurrent ? '2px solid #0284C7' : `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
                                      background: isCurrent ? (isDark ? '#0369a120' : '#E0F2FE') : (isDark ? '#1e293b' : '#F8FAFC'),
                                      cursor: 'pointer',
                                      textAlign: 'left',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '4px',
                                      transition: 'all 0.15s ease'
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                      <span style={{ fontSize: '11px', fontWeight: 800, color: '#0284C7' }}>
                                        #{idx + 1} Bank
                                      </span>
                                      {isCurrent && <span style={{ fontSize: '10px', color: '#0284C7', fontWeight: 900 }}>✓ Selected</span>}
                                    </div>
                                    <span style={{ fontSize: '13px', fontWeight: 800, color: isDark ? '#F8FAFC' : '#0F172A' }}>
                                      {prod.name}
                                    </span>
                                    <span style={{ fontSize: '11px', color: isDark ? '#94A3B8' : '#64748B' }}>
                                      {prod.bank_name} • {prod.interest_rate}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {form.loan_type === 'cibil' && form.provider_type === 'finance' && (
                          <div style={{
                            padding: '12px 14px',
                            background: isDark ? '#0f172a' : '#FFFFFF',
                            border: `1.5px dashed ${isDark ? '#38bdf8' : '#0284c7'}`,
                            borderRadius: '12px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '4px' }}>
                              <span style={{ fontSize: '12px', fontWeight: 900, color: isDark ? '#38BDF8' : '#0369A1' }}>
                                ⚡ Click to Pre-fill CIBIL Finance Product (7 designated products with UTM links):
                              </span>
                              <span style={{ fontSize: '11px', color: isDark ? '#94A3B8' : '#64748B', fontWeight: 600 }}>
                                Pre-fills Direct Link & Linked Share UTMs
                              </span>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)', gap: '8px' }}>
                              {CIBIL_FINANCE_PRESET_PRODUCTS.map((prod, idx) => {
                                const isCurrent = form.name.toLowerCase() === prod.name.toLowerCase();
                                return (
                                  <button
                                    type="button"
                                    key={prod.name}
                                    onClick={() => handleApplyPresetProduct(prod)}
                                    style={{
                                      padding: '8px 10px',
                                      borderRadius: '10px',
                                      border: isCurrent ? '2px solid #0284C7' : `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
                                      background: isCurrent ? (isDark ? '#0369a120' : '#E0F2FE') : (isDark ? '#1e293b' : '#F8FAFC'),
                                      cursor: 'pointer',
                                      textAlign: 'left',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '2px',
                                      transition: 'all 0.15s ease'
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                      <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#0284C7' }}>
                                        #{idx + 1} Finance
                                      </span>
                                      {isCurrent && <span style={{ fontSize: '9.5px', color: '#0284C7', fontWeight: 900 }}>✓ Selected</span>}
                                    </div>
                                    <span style={{ fontSize: '12.5px', fontWeight: 800, color: isDark ? '#F8FAFC' : '#0F172A' }}>
                                      {prod.name}
                                    </span>
                                    <span style={{ fontSize: '10.5px', color: isDark ? '#94A3B8' : '#64748B' }}>
                                      {prod.interest_rate} • {prod.disbursal_time}
                                    </span>
                                    <span style={{ fontSize: '9.5px', color: '#2563eb', fontWeight: 700, marginTop: '2px' }}>
                                      🔗 UTM Link Ready
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* PRESET PRODUCT QUICK-FILL: INCOME-BASED BANK (7 PRODUCTS) */}
                        {form.loan_type === 'income' && form.provider_type === 'bank' && (
                          <div style={{
                            padding: '12px 14px',
                            background: isDark ? '#0f172a' : '#FFFFFF',
                            border: `1.5px dashed ${isDark ? '#38bdf8' : '#0284c7'}`,
                            borderRadius: '12px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '4px' }}>
                              <span style={{ fontSize: '12px', fontWeight: 900, color: isDark ? '#38BDF8' : '#0369A1' }}>
                                ⚡ Click to Pre-fill Income Bank Product (7 designated banks: HDFC, Indusind, Yes, ICICI, Kotak, AXIS, IDFC):
                              </span>
                              <span style={{ fontSize: '11px', color: isDark ? '#94A3B8' : '#64748B', fontWeight: 600 }}>
                                Auto-fills name, bank, criteria & specs
                              </span>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)', gap: '8px' }}>
                              {INCOME_BANK_PRESET_PRODUCTS.map((prod, idx) => {
                                const isCurrent = form.name.toLowerCase() === prod.name.toLowerCase();
                                return (
                                  <button
                                    type="button"
                                    key={prod.name}
                                    onClick={() => handleApplyPresetProduct(prod)}
                                    style={{
                                      padding: '8px 10px',
                                      borderRadius: '10px',
                                      border: isCurrent ? '2px solid #0284C7' : `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
                                      background: isCurrent ? (isDark ? '#0369a120' : '#E0F2FE') : (isDark ? '#1e293b' : '#F8FAFC'),
                                      cursor: 'pointer',
                                      textAlign: 'left',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '2px',
                                      transition: 'all 0.15s ease'
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                      <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#0284C7' }}>
                                        #{idx + 1} Bank
                                      </span>
                                      {isCurrent && <span style={{ fontSize: '9.5px', color: '#0284C7', fontWeight: 900 }}>✓ Selected</span>}
                                    </div>
                                    <span style={{ fontSize: '12.5px', fontWeight: 800, color: isDark ? '#F8FAFC' : '#0F172A' }}>
                                      {prod.name}
                                    </span>
                                    <span style={{ fontSize: '10.5px', color: isDark ? '#94A3B8' : '#64748B' }}>
                                      {prod.bank_name} • {prod.interest_rate}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* PRESET PRODUCT QUICK-FILL: INCOME-BASED FINANCE (7 PRODUCTS) */}
                        {form.loan_type === 'income' && form.provider_type === 'finance' && (
                          <div style={{
                            padding: '12px 14px',
                            background: isDark ? '#0f172a' : '#FFFFFF',
                            border: `1.5px dashed ${isDark ? '#38bdf8' : '#0284c7'}`,
                            borderRadius: '12px'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '4px' }}>
                              <span style={{ fontSize: '12px', fontWeight: 900, color: isDark ? '#38BDF8' : '#0369A1' }}>
                                ⚡ Click to Pre-fill Income Finance Product (7 designated products with UTM links):
                              </span>
                              <span style={{ fontSize: '11px', color: isDark ? '#94A3B8' : '#64748B', fontWeight: 600 }}>
                                Pre-fills Direct Link & Linked Share UTMs
                              </span>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, 1fr)', gap: '8px' }}>
                              {INCOME_FINANCE_PRESET_PRODUCTS.map((prod, idx) => {
                                const isCurrent = form.name.toLowerCase() === prod.name.toLowerCase();
                                return (
                                  <button
                                    type="button"
                                    key={prod.name}
                                    onClick={() => handleApplyPresetProduct(prod)}
                                    style={{
                                      padding: '8px 10px',
                                      borderRadius: '10px',
                                      border: isCurrent ? '2px solid #0284C7' : `1px solid ${isDark ? '#334155' : '#E2E8F0'}`,
                                      background: isCurrent ? (isDark ? '#0369a120' : '#E0F2FE') : (isDark ? '#1e293b' : '#F8FAFC'),
                                      cursor: 'pointer',
                                      textAlign: 'left',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '2px',
                                      transition: 'all 0.15s ease'
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                      <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#0284C7' }}>
                                        #{idx + 1} Finance
                                      </span>
                                      {isCurrent && <span style={{ fontSize: '9.5px', color: '#0284C7', fontWeight: 900 }}>✓ Selected</span>}
                                    </div>
                                    <span style={{ fontSize: '12.5px', fontWeight: 800, color: isDark ? '#F8FAFC' : '#0F172A' }}>
                                      {prod.name}
                                    </span>
                                    <span style={{ fontSize: '10.5px', color: isDark ? '#94A3B8' : '#64748B' }}>
                                      {prod.interest_rate} • {prod.disbursal_time}
                                    </span>
                                    <span style={{ fontSize: '9.5px', color: '#2563eb', fontWeight: 700, marginTop: '2px' }}>
                                      🔗 UTM Link Ready
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* CARD NETWORK & VARIANT (ONLY SHOWN FOR CREDIT CARDS / NON-LOANS) */}
                  {!isLoanCategory && (
                    <>
                      <div>
                        <label style={S.label}>Card Network</label>
                        <select value={form.card_network} onChange={(e) => setForm({ ...form, card_network: e.target.value })} style={{ ...S.input, height: '42px', fontWeight: 700 }}>
                          {CARD_NETWORKS.map(net => <option key={net} value={net}>{net}</option>)}
                        </select>
                      </div>

                      <div>
                        <label style={S.label}>Card Variant</label>
                        <select value={form.card_variant} onChange={(e) => setForm({ ...form, card_variant: e.target.value })} style={{ ...S.input, height: '42px', fontWeight: 700 }}>
                          {CARD_VARIANTS.map(v => <option key={v} value={v}>{v}</option>)}
                        </select>
                      </div>
                    </>
                  )}

                  {/* LOAN-RELATED FIELDS (SHOWN WHEN LOAN CATEGORY) */}
                  {isLoanCategory && (
                    <>
                      <div>
                        <label style={S.label}>Minimum Loan Amount (₹)</label>
                        <input
                          type="number"
                          placeholder="e.g. 50000"
                          value={form.min_amount}
                          onChange={(e) => setForm({ ...form, min_amount: e.target.value })}
                          style={{ ...S.input, height: '42px' }}
                        />
                      </div>

                      <div>
                        <label style={S.label}>Maximum Loan Amount (₹)</label>
                        <input
                          type="number"
                          placeholder="e.g. 4000000"
                          value={form.max_amount}
                          onChange={(e) => setForm({ ...form, max_amount: e.target.value })}
                          style={{ ...S.input, height: '42px' }}
                        />
                      </div>

                      <div>
                        <label style={S.label}>Loan Tenure (Repayment Period) *</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. 12 - 60 Months"
                          value={form.time_period}
                          onChange={(e) => setForm({ ...form, time_period: e.target.value })}
                          style={{ ...S.input, height: '42px', fontWeight: 700 }}
                        />
                      </div>

                      <div>
                        <label style={S.label}>Disbursal / Approval Speed</label>
                        <input
                          type="text"
                          placeholder="e.g. Instant (10 Seconds) or 24-48 Hours"
                          value={form.disbursal_time}
                          onChange={(e) => setForm({ ...form, disbursal_time: e.target.value })}
                          style={{ ...S.input, height: '42px' }}
                        />
                      </div>
                    </>
                  )}

                  <div>
                    <label style={S.label}>{isLoanCategory ? 'Product / Loan Image (Upload File or URL)' : 'Card Image (Upload File or URL)'}</label>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setCardImageFile(e.target.files[0])}
                      style={{ ...S.input, padding: '8px', cursor: 'pointer' }}
                    />
                    <input
                      type="text"
                      placeholder={isLoanCategory ? "Or paste image URL (https://.../loan.png)" : "Or paste image URL (https://.../card.png)"}
                      value={form.image_url}
                      onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                      style={{ ...S.input, height: '38px', marginTop: '6px' }}
                    />
                    {(cardImageFile || form.image_url) && (
                      <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <img
                          src={cardImageFile ? URL.createObjectURL(cardImageFile) : getCleanImageUrl(form.image_url)}
                          alt="Preview"
                          style={{ width: '80px', height: '50px', objectFit: 'contain', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                        />
                        <span style={{ fontSize: '12px', color: '#64748b' }}>
                          {cardImageFile ? `File: ${cardImageFile.name}` : 'URL Preview'}
                        </span>
                      </div>
                    )}
                  </div>

                  {!isLoanCategory && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '24px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 800, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={form.is_lifetime_free}
                          onChange={(e) => setForm({ ...form, is_lifetime_free: e.target.checked, annual_fee: e.target.checked ? 'Lifetime Free' : form.annual_fee })}
                          style={{ width: '18px', height: '18px' }}
                        />
                        <span style={{ color: '#3b82f6' }}>Is Lifetime Free?</span>
                      </label>
                    </div>
                  )}

                  <div style={{ gridColumn: 'span 2' }}>
                    <label style={S.label}>{isLoanCategory ? 'Short Loan Description' : 'Short Card Description'}</label>
                    <textarea
                      rows={3}
                      placeholder={isLoanCategory ? "Write 1-2 line summary of loan terms, speed, and borrower criteria..." : "Write 1-2 line summary of the card..."}
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      style={{ ...S.input }}
                    />
                  </div>

                  <div style={{ gridColumn: 'span 2' }}>
                    <label style={S.label}>Public Application URL</label>
                    <input
                      type="text"
                      placeholder="https://applyonline... (Direct customer application link)"
                      value={form.public_url}
                      onChange={(e) => setForm({ ...form, public_url: e.target.value })}
                      style={{ ...S.input, height: '42px' }}
                    />
                  </div>

                  <div style={{ gridColumn: 'span 2' }}>
                    <label style={S.label}>Partner Application URL (Optional)</label>
                    <input
                      type="text"
                      placeholder="https://applyonline... (Partner referral link)"
                      value={form.partner_url}
                      onChange={(e) => setForm({ ...form, partner_url: e.target.value })}
                      style={{ ...S.input, height: '42px' }}
                    />
                  </div>
                </div>
              )}

              {/* TAB 2: FEES & ELIGIBILITY */}
              {modalTab === 'fees' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                  {isLoanCategory ? (
                    <>
                      <div>
                        <label style={{ ...S.label, fontWeight: 800, color: isDark ? '#38BDF8' : '#0284C7' }}>
                          Interest Rate (% p.a.) *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. 10.49% p.a. onwards"
                          value={form.interest_rate}
                          onChange={(e) => setForm({ ...form, interest_rate: e.target.value })}
                          style={{ ...S.input, height: '42px', fontWeight: 700 }}
                        />
                      </div>

                      <div>
                        <label style={{ ...S.label, fontWeight: 800, color: isDark ? '#38BDF8' : '#0284C7' }}>
                          Processing Fee *
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Up to 1.5% + GST or Flat ₹999"
                          value={form.processing_fee}
                          onChange={(e) => setForm({ ...form, processing_fee: e.target.value })}
                          style={{ ...S.input, height: '42px', fontWeight: 700 }}
                        />
                      </div>

                      <div style={{ gridColumn: 'span 2' }}>
                        <label style={S.label}>Foreclosure / Prepayment Charges (Optional)</label>
                        <input
                          type="text"
                          placeholder="e.g. Zero charges after 12 EMIs or 2% on outstanding principal"
                          value={form.foreclosure_charges}
                          onChange={(e) => setForm({ ...form, foreclosure_charges: e.target.value })}
                          style={{ ...S.input, height: '42px' }}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label style={S.label}>Joining Fee</label>
                        <input type="text" placeholder="e.g. ₹0 or ₹500" value={form.joining_fee} onChange={(e) => setForm({ ...form, joining_fee: e.target.value })} style={{ ...S.input, height: '42px' }} />
                      </div>
                      <div>
                        <label style={S.label}>Annual Fee</label>
                        <input type="text" placeholder="e.g. ₹500 (Waived on ₹50k spend)" value={form.annual_fee} onChange={(e) => setForm({ ...form, annual_fee: e.target.value })} style={{ ...S.input, height: '42px' }} />
                      </div>
                      <div style={{ gridColumn: 'span 2' }}>
                        <label style={S.label}>Interest Rate (Optional)</label>
                        <input type="text" placeholder="e.g. 3.5% p.m." value={form.interest_rate} onChange={(e) => setForm({ ...form, interest_rate: e.target.value })} style={{ ...S.input, height: '42px' }} />
                      </div>
                    </>
                  )}

                  <div>
                    <label style={S.label}>Minimum Monthly Income (₹)</label>
                    <input type="number" placeholder="25000" value={form.min_income} onChange={(e) => setForm({ ...form, min_income: e.target.value })} style={{ ...S.input, height: '42px' }} />
                  </div>
                  <div>
                    <label style={S.label}>Minimum CIBIL Score</label>
                    <input type="number" placeholder="750" value={form.cibil_required} onChange={(e) => setForm({ ...form, cibil_required: e.target.value })} style={{ ...S.input, height: '42px' }} />
                  </div>
                  <div>
                    <label style={S.label}>Minimum Age</label>
                    <input type="number" value={form.min_age} onChange={(e) => setForm({ ...form, min_age: e.target.value })} style={{ ...S.input, height: '42px' }} />
                  </div>
                  <div>
                    <label style={S.label}>Maximum Age</label>
                    <input type="number" value={form.max_age} onChange={(e) => setForm({ ...form, max_age: e.target.value })} style={{ ...S.input, height: '42px' }} />
                  </div>
                </div>
              )}

              {/* TAB 3: BENEFITS */}
              {modalTab === 'benefits' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={S.label}>{isLoanCategory ? 'Loan Purpose / Category' : 'Best For Category'}</label>
                      <select value={form.best_for} onChange={(e) => setForm({ ...form, best_for: e.target.value })} style={{ ...S.input, height: '42px', fontWeight: 700 }}>
                        {(isLoanCategory ? LOAN_PURPOSE_OPTIONS : BEST_FOR_OPTIONS).map(opt => <option key={opt} value={opt}>{opt}</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={S.label}>{isLoanCategory ? 'Disbursal Speed Tag' : 'Reward Rate Tag'}</label>
                      <input
                        type="text"
                        placeholder={isLoanCategory ? "e.g. Instant 10-Sec Approval" : "e.g. 5% Cashback"}
                        value={form.compare_reward_rate}
                        onChange={(e) => setForm({ ...form, compare_reward_rate: e.target.value })}
                        style={{ ...S.input, height: '42px' }}
                      />
                    </div>
                    <div>
                      <label style={S.label}>{isLoanCategory ? 'Loan Limit Tag' : 'Lounge Access Tag'}</label>
                      <input
                        type="text"
                        placeholder={isLoanCategory ? "e.g. Up to ₹40 Lakhs" : "e.g. 4 Passes/Year"}
                        value={form.compare_lounge}
                        onChange={(e) => setForm({ ...form, compare_lounge: e.target.value })}
                        style={{ ...S.input, height: '42px' }}
                      />
                    </div>
                  </div>

                  {!isLoanCategory && (
                    <div>
                      <label style={S.label}>Welcome Benefits</label>
                      <input type="text" placeholder="e.g. Amazon voucher worth ₹500" value={form.welcome_benefits} onChange={(e) => setForm({ ...form, welcome_benefits: e.target.value })} style={{ ...S.input, height: '42px' }} />
                    </div>
                  )}

                  <div>
                    <label style={S.label}>{isLoanCategory ? 'Key Loan Highlights & Features (Bullets)' : 'Key Features (Bullets on Card List)'}</label>
                    {form.features.map((feat, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: '10px', marginBottom: '8px' }}>
                        <input
                          type="text"
                          placeholder={`Feature #${idx + 1}`}
                          value={feat}
                          onChange={(e) => {
                            const next = [...form.features];
                            next[idx] = e.target.value;
                            setForm({ ...form, features: next });
                          }}
                          style={{ ...S.input, flex: 1, height: '40px' }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = (Array.isArray(form.features) ? form.features : []).filter((_, i) => i !== idx);
                            setForm({ ...form, features: next });
                          }}
                          style={{ padding: '6px 12px', background: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Delete
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, features: [...form.features, ''] })}
                      style={{ padding: '6px 14px', background: C.teal, color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      + Add Feature
                    </button>
                  </div>

                  <div>
                    <label style={S.label}>{isLoanCategory ? 'Detailed Loan Features (Title & Description)' : 'Benefit Cards (Title & Description)'}</label>
                    {form.benefits.map((b, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: '10px', background: isDark ? '#1e293b' : '#f8fafc', padding: '10px', borderRadius: '10px', marginBottom: '8px' }}>
                        <input
                          type="text"
                          placeholder="Title"
                          value={b.title}
                          onChange={(e) => {
                            const next = [...form.benefits];
                            next[idx].title = e.target.value;
                            setForm({ ...form, benefits: next });
                          }}
                          style={{ ...S.input, flex: 1, height: '40px' }}
                        />
                        <input
                          type="text"
                          placeholder="Description"
                          value={b.description}
                          onChange={(e) => {
                            const next = [...form.benefits];
                            next[idx].description = e.target.value;
                            setForm({ ...form, benefits: next });
                          }}
                          style={{ ...S.input, flex: 2, height: '40px' }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = (Array.isArray(form.benefits) ? form.benefits : []).filter((_, i) => i !== idx);
                            setForm({ ...form, benefits: next });
                          }}
                          style={{ padding: '6px 12px', background: '#fee2e2', color: '#dc2626', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, benefits: [...form.benefits, { title: '', description: '' }] })}
                      style={{ padding: '6px 14px', background: C.teal, color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      + Add Benefit Card
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 4: DOCUMENTS & FAQS */}
              {modalTab === 'documents' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <label style={S.label}>Required Documents Checklist</label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '8px' }}>
                      {DOCUMENT_OPTIONS.map(doc => {
                        const checked = form.required_documents.includes(doc);
                        return (
                          <label key={doc} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = checked ? (Array.isArray(form.required_documents) ? form.required_documents : []).filter(d => d !== doc) : [...form.required_documents, doc];
                                setForm({ ...form, required_documents: next });
                              }}
                            />
                            <span>{doc}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label style={S.label}>Frequently Asked Questions (Unlimited)</label>
                    {(form.faqs || []).map((faq, idx) => (
                      <div key={idx} style={{ background: isDark ? '#1e293b' : '#f8fafc', padding: '10px', borderRadius: '10px', marginBottom: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <input
                          type="text"
                          placeholder="Question"
                          value={faq.question}
                          onChange={(e) => {
                            const next = [...(form.faqs || [])];
                            next[idx].question = e.target.value;
                            setForm({ ...form, faqs: next });
                          }}
                          style={{ ...S.input, height: '38px', fontWeight: 700 }}
                        />
                        <textarea
                          rows={2}
                          placeholder="Answer"
                          value={faq.answer}
                          onChange={(e) => {
                            const next = [...(form.faqs || [])];
                            next[idx].answer = e.target.value;
                            setForm({ ...form, faqs: next });
                          }}
                          style={{ ...S.input }}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = (Array.isArray(form.faqs) ? form.faqs : []).filter((_, i) => i !== idx);
                            setForm({ ...form, faqs: next });
                          }}
                          style={{ color: '#EF4444', background: 'none', border: 'none', cursor: 'pointer', fontSize: '12px', fontWeight: 700, alignSelf: 'flex-end' }}
                        >
                          Remove FAQ
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, faqs: [...(form.faqs || []), { question: '', answer: '' }] })}
                      style={{ padding: '6px 14px', background: C.teal, color: '#FFF', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      + Add Question & Answer
                    </button>
                  </div>
                </div>
              )}

               {/* TAB 5: MARKETING & LINKS */}
              {modalTab === 'marketing' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div>
                    <label style={S.label}>{isLoanCategory ? 'Loan Badge' : 'Card Badge'}</label>
                    <select value={form.badge} onChange={(e) => setForm({ ...form, badge: e.target.value })} style={{ ...S.input, height: '42px', fontWeight: 700 }}>
                      <option value="">-- No Badge --</option>
                      {BADGE_OPTIONS.map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </div>

                  <div>
                    <label style={S.label}>Display Priority Order</label>
                    <input type="number" value={form.display_order} onChange={(e) => setForm({ ...form, display_order: e.target.value })} style={{ ...S.input, height: '42px' }} />
                  </div>

                  <div style={{ gridColumn: 'span 2', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px', background: isDark ? '#1e293b' : '#f8fafc', padding: '16px', borderRadius: '12px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer', fontWeight: 600 }}>
                      <input type="checkbox" checked={form.show_on_website} onChange={(e) => setForm({ ...form, show_on_website: e.target.checked })} />
                      <span>Show on Home Page</span>
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer', fontWeight: 600 }}>
                      <input type="checkbox" checked={form.show_in_partner} onChange={(e) => setForm({ ...form, show_in_partner: e.target.checked })} />
                      <span>Show on Partner Page</span>
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer', fontWeight: 600 }}>
                      <input type="checkbox" checked={form.is_popular} onChange={(e) => setForm({ ...form, is_popular: e.target.checked })} />
                      <span>{isLoanCategory ? 'Popular Loan Section' : 'Popular Credit Card Section'}</span>
                    </label>
                  </div>

                  {/* APPLICATION LINKS (Home Page & Partner Page) */}
                  <div style={{ gridColumn: 'span 2', display: 'flex', flexDirection: 'column', gap: '14px', background: isDark ? '#0f172a' : '#f1f5f9', padding: '16px', borderRadius: '12px', border: `1px solid ${C.border}` }}>
                    <div style={{ fontWeight: 800, fontSize: '13.5px', color: C.text, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {isLoanCategory ? '🔗 Loan Application Links' : '🔗 Credit Card Application Links'}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                      <div>
                        <label style={S.label}>Home Page Link (Public Application URL)</label>
                        <input
                          type="url"
                          placeholder={isLoanCategory ? "https://bank.com/apply/personal-loan-home" : "https://bank.com/apply/credit-card-home"}
                          value={form.public_url || ''}
                          onChange={(e) => setForm({ ...form, public_url: e.target.value })}
                          style={{ ...S.input, height: '42px' }}
                        />
                      </div>

                      <div>
                        <label style={S.label}>Partner Page Link (Partner Portal URL)</label>
                        <input
                          type="url"
                          placeholder={isLoanCategory ? "https://bank.com/apply/personal-loan-partner" : "https://bank.com/apply/credit-card-partner"}
                          value={form.partner_url || ''}
                          onChange={(e) => setForm({ ...form, partner_url: e.target.value })}
                          style={{ ...S.input, height: '42px' }}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                      <div>
                        <label style={S.label}>Apply Button Display Label</label>
                        <input
                          type="text"
                          placeholder="Apply Now"
                          value={form.button_text || 'Apply Now'}
                          onChange={(e) => setForm({ ...form, button_text: e.target.value })}
                          style={{ ...S.input, height: '42px' }}
                        />
                      </div>

                      <div>
                        <label style={S.label}>Redirect Target Window</label>
                        <select
                          value={form.redirect_type || 'new_tab'}
                          onChange={(e) => setForm({ ...form, redirect_type: e.target.value })}
                          style={{ ...S.input, height: '42px', fontWeight: 700 }}
                        >
                          <option value="new_tab">Open in New Tab</option>
                          <option value="same_tab">Open in Same Tab</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 6: SEO */}
              {modalTab === 'seo' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div>
                    <label style={S.label}>URL Slug (Auto-generated)</label>
                    <input type="text" placeholder="e.g. hdfc-regalia-gold" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} style={{ ...S.input, height: '42px' }} />
                  </div>

                  <div>
                    <label style={S.label}>Meta Title</label>
                    <input type="text" placeholder="SEO Title" value={form.meta_title} onChange={(e) => setForm({ ...form, meta_title: e.target.value })} style={{ ...S.input, height: '42px' }} />
                  </div>

                  <div>
                    <label style={S.label}>Meta Description</label>
                    <textarea rows={3} placeholder="SEO Meta Description" value={form.meta_description} onChange={(e) => setForm({ ...form, meta_description: e.target.value })} style={{ ...S.input }} />
                  </div>
                </div>
              )}

              {/* TAB 7: LIVE PREVIEW */}
              {modalTab === 'preview' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <h4 style={{ fontSize: '14px', fontWeight: 800, margin: 0, color: C.textLight }}>
                    {isLoanCategory ? 'Live Loan Product Preview:' : 'Live Website Card Preview:'}
                  </h4>
                  
                  <div style={{
                    background: isDark ? '#1e293b' : '#ffffff',
                    borderRadius: '20px',
                    border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`,
                    padding: '20px',
                    maxWidth: '420px',
                    margin: '0 auto',
                    width: '100%',
                    boxShadow: '0 10px 30px rgba(0,0,0,0.1)'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                      <span style={{ fontSize: '11px', fontWeight: 800, color: selectedBank?.theme_color || '#2563EB', textTransform: 'uppercase' }}>
                        {form.sub_category} {isPersonalLoan ? `• ${form.loan_type === 'cibil' ? 'CIBIL-Based' : 'Income-Based'} • ${form.provider_type === 'bank' ? 'Bank' : 'Finance'}` : ''}
                      </span>
                      {form.badge && (
                        <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 8px', borderRadius: '12px', background: '#F59E0B20', color: '#D97706' }}>
                          ★ {form.badge}
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '16px', alignItems: 'center', marginBottom: '16px' }}>
                      <div style={{ width: '80px', height: '52px', borderRadius: '10px', background: isDark ? '#0f172a' : '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '4px', border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}` }}>
                        <img
                          src={cardImageFile ? URL.createObjectURL(cardImageFile) : getCleanImageUrl(form.image_url || selectedBank?.logo_url)}
                          alt="Preview"
                          style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                        />
                      </div>
                      <div>
                        <h3 style={{ fontSize: '16px', fontWeight: 800, margin: '0 0 4px 0' }}>{form.name || (isLoanCategory ? "Loan Product Name" : "Card Name")}</h3>
                        {isLoanCategory ? (
                          <p style={{ fontSize: '12px', color: '#2563EB', margin: 0, fontWeight: 800 }}>
                            {form.interest_rate || '10.49% p.a.'} {form.time_period ? `• ${form.time_period}` : ''}
                          </p>
                        ) : (
                          <p style={{ fontSize: '12px', color: form.is_lifetime_free ? '#3b82f6' : '#64748b', margin: 0, fontWeight: 700 }}>
                            {form.is_lifetime_free ? 'Lifetime Free' : form.annual_fee}
                          </p>
                        )}
                      </div>
                    </div>

                    {isLoanCategory && (form.min_amount || form.max_amount || form.processing_fee) && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', borderRadius: '8px', background: isDark ? '#0f172a' : '#F1F5F9', marginBottom: '12px', fontSize: '11.5px', fontWeight: 700 }}>
                        <div>
                          <span style={{ color: '#64748b', display: 'block' }}>Loan Limit</span>
                          <span>{form.max_amount ? `Up to ₹${Number(form.max_amount).toLocaleString('en-IN')}` : 'Flexible'}</span>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <span style={{ color: '#64748b', display: 'block' }}>Processing Fee</span>
                          <span>{form.processing_fee || 'Standard'}</span>
                        </div>
                      </div>
                    )}

                    <p style={{ fontSize: '13px', color: isDark ? '#cbd5e1' : '#475569', margin: '0 0 12px 0', lineHeight: 1.4 }}>
                      {form.description || (isLoanCategory ? "Loan product description goes here..." : "Card description goes here...")}
                    </p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '16px' }}>
                      {(Array.isArray(form.features) ? form.features : []).filter(f => f).slice(0, 3).map((f, i) => (
                        <div key={i} style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px', color: isDark ? '#94a3b8' : '#64748b' }}>
                          <MdCheckCircle size={14} style={{ color: '#3b82f6', flexShrink: 0 }} />
                          <span>{f}</span>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      style={{
                        width: '100%',
                        padding: '10px',
                        background: selectedBank?.button_color || '#2563EB',
                        color: '#FFFFFF',
                        border: 'none',
                        borderRadius: '10px',
                        fontSize: '13px',
                        fontWeight: 800,
                        cursor: 'pointer'
                      }}
                    >
                      {form.button_text || 'Apply Now'}
                    </button>
                  </div>
                </div>
              )}

              {/* ACTION FOOTER */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px', borderTop: `1px solid ${C.border}`, paddingTop: '16px' }}>
                <button type="button" onClick={() => setModalOpen(false)} style={{ padding: '10px 18px', borderRadius: '10px', border: `1px solid ${C.border}`, background: 'transparent', color: C.text, fontWeight: 700, cursor: 'pointer' }}>
                  Cancel
                </button>
                <button type="submit" disabled={submitting} style={{ padding: '10px 24px', borderRadius: '10px', border: 'none', background: C.teal, color: '#FFF', fontWeight: 800, cursor: 'pointer' }}>
                  {submitting ? 'Saving...' : 'Save Product'}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

    </div>
  );
}
