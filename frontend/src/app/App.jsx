import React from 'react';
import './App.css';

function App() {
  return (
    <div
      style={{
        minHeight: '100vh',
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#F5F8F7',
        padding: '24px',
        boxSizing: 'border-box',
        fontFamily: 'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '480px',
          backgroundColor: '#FFFFFF',
          border: '1px solid #E3EBE8',
          borderRadius: '8px',
          padding: '44px 32px',
          textAlign: 'center',
          boxShadow: '0 8px 28px rgba(16, 24, 40, 0.06)',
        }}
      >
        <img
          src="/favicon.png"
          alt="GharKaPaisa"
          style={{
            width: '56px',
            height: '56px',
            objectFit: 'contain',
            margin: '0 auto 20px',
            display: 'block',
          }}
        />
        <span
          style={{
            display: 'inline-block',
            backgroundColor: '#E8F7EF',
            color: '#008A60',
            fontSize: '12px',
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            padding: '6px 12px',
            borderRadius: '8px',
            marginBottom: '16px',
          }}
        >
          GharKaPaisa
        </span>
        <h1
          style={{
            margin: '0 0 10px',
            fontSize: '30px',
            fontWeight: 800,
            color: '#101828',
            letterSpacing: '-0.02em',
          }}
        >
          Coming Soon
        </h1>
        <p
          style={{
            margin: 0,
            fontSize: '15px',
            lineHeight: 1.6,
            color: '#475467',
          }}
        >
          We are working on something new. Please check back soon.
        </p>
      </div>
    </div>
  );
}

export default App;
