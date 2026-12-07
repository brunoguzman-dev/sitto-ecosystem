import type { Config } from "tailwindcss";
import containerQueries from "@tailwindcss/container-queries";

/**
 * Tokens del sistema visual Sitto (fuente: design/05-Wireframes-Bento-iPhone).
 * Paleta oficial: Tinta, Papel, Oliva, Monte y Vino.
 */
const config: Config = {
  darkMode: ['selector', '.sitto-dark'],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'var(--font-sitto-sans)',
          '"Plus Jakarta Sans"',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Helvetica Neue"',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
        mono: [
          'var(--font-sitto-mono)',
          '"JetBrains Mono"',
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'monospace',
        ],
      },
      colors: {
        // Sitto 4.0 Precision Studio Tokens (Crisp Light + Obsidian Dark Studio)
        tinta: "#0E1210",       // Obsidian Slate (Texto principal)
        papel: "#F7F8FA",       // Crisp Light Canvas
        stone: {
          50: "#F7F8FA",
          100: "#F3F4F6",
          200: "#E5E7EB",
          300: "#D1D5DB",
          400: "#9CA3AF",
          500: "#6B7280",
          600: "#4B5563",
          700: "#374151",
          800: "#1F2937",
          950: "#0E1210",
        },
        olive: {
          50: "#F7FAEB",        // Fondos de selección suave y hover
          100: "#ECF4CE",
          200: "#D8E99D",
          300: "#B4D927",       // Lime Pulse (Acento modo oscuro / Fintech)
          400: "#8FB31A",
          500: "#6E8B14",       // Electric Moss (Botón CTA primario)
          600: "#556D10",       // Hover de CTA primario
          700: "#3B4D1F",       // Cypress Olive (Categoría Oficina Propia)
          800: "#2D3B1A",
          900: "#243016",       // Cypress Forest (Superficie institucional de marca)
          950: "#141C0B",
        },
        // Compatibilidad con código previo pero calibrado a Sitto 2.0
        oliva: "#6E8B14",       // Electric Moss (CTA primario)
        monte: "#243016",       // Cypress Forest (Cabeceras de marca)
        lime: "#B4D927",        // Lime Pulse (Acentos sobre fondos oscuros)
        vino: "#B42318",        // Crimson Alert (Alertas y errores accesibles)
        crema: "#F7FAEB",       // Olive 50
        borderStone: "#E5E7EB", // Borde neutro Crisp Light Studio
        
        // Semantic status tokens (armonizados con Sitto Olive-Moss)
        semantic: {
          successText: "#495F08",
          successBg: "#ECF4CE",
          successBorder: "#C5DE7A",
          warningText: "#B45309",
          warningBg: "#FEF3C7",
          warningBorder: "#FCD34D",
          dangerText: "#B42318",
          dangerBg: "#FEE4E2",
          dangerBorder: "#FDA29B",
          infoText: "#334155",
          infoBg: "#EFF1F4",
          infoBorder: "#CBD5E1",
        },

        // Categorical 4 nodes
        nodoOficina: "#3B4D1F",
        nodoCafe: "#C8643B",
        nodoCoworking: "#D49B27",
        nodoRemoto: "#475569",
      },
      borderRadius: {
        card: "14px",
        btn: "12px",
        chip: "6px",
      },
      boxShadow: {
        "2xs": "0 1px 2px rgba(14,18,16,0.04)",
        sheet: "0 -8px 32px rgba(14,18,16,0.12)",
        pop: "0 12px 40px rgba(14,18,16,0.14)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "slide-in": {
          "0%": { transform: "translateX(100%)" },
          "100%": { transform: "translateX(0)" },
        },
        "sheet-up": {
          "0%": { transform: "translateY(100%)" },
          "100%": { transform: "translateY(0)" },
        },
      },
      animation: {
        "fade-up": "fade-up 220ms ease-out both",
        "slide-in": "slide-in 240ms cubic-bezier(0.2,0.8,0.2,1) both",
        "sheet-up": "sheet-up 240ms cubic-bezier(0.2,0.8,0.2,1) both",
      },
    },
  },
  plugins: [containerQueries],
};

export default config;
