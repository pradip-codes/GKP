import React from 'react';
import { FaMobileAlt, FaFileInvoiceDollar, FaMoneyBillWave, FaTags } from "react-icons/fa";

export const moneyTransfer = [
  { label: "Recharge", icon: <FaMobileAlt />, desc: "Prepaid & Postpaid", color: "#2980b9" },
  { label: "Bill", icon: <FaFileInvoiceDollar />, desc: "DTH, OTT & Electricity", color: "#f39c12" },
  { label: "FASTag", icon: <FaTags />, desc: "Recharge FASTag tag", color: "#3498db" },
  { label: "Loan Repay", icon: <FaMoneyBillWave />, desc: "EMI & Loan Payments", color: "#8e44ad" }
];

const OLD_TILES = "To Mobile,Recharge,Electricity,Loan Repay,FASTag";
/** The first five tiles are still saved in the CMS of existing sites. Tiles an admin has changed are kept. */
export const isOldMoneyTransfer = (items) => items.map((item) => item.label).join() === OLD_TILES;

