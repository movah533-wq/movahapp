import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./motion.css";
import { APP_NAME } from "@/lib/supabase";
import SplashIntro from "@/components/SplashIntro";
import AppGuard from "@/components/AppGuard";

export const metadata: Metadata = {
  title: `${APP_NAME} — fitness, saúde e bem-estar`,
  description: "Rede social de fitness, saúde e bem-estar com evolução, programas de treinamento e loja fitness.",
  applicationName: APP_NAME,
  appleWebApp: {
    capable: true,
    title: APP_NAME,
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/movah-icon-v2.png",
    apple: "/movah-icon-v2.png",
  },
  other: {
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  themeColor: "#050308",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body>
        {/* Guarda o convite de instalação assim que o navegador oferece,
            pra nenhum botão de baixar ficar sem o que fazer. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__movahInstallPrompt=e;});" +
              "window.addEventListener('appinstalled',function(){window.__movahInstallPrompt=null;});" +
              // Cor do aplicativo escolhida pela pessoa: aplica antes
              // de pintar, pra não piscar o roxo padrão.
              "try{var tc=localStorage.getItem('movah-theme-choice');var tv=localStorage.getItem('movah-theme-vars');" +
              "if(tc&&tc!=='movah'&&tv){document.documentElement.dataset.movahTheme=tc.indexOf('custom:')===0?'custom':tc;" +
              "var vars=JSON.parse(tv);for(var k in vars)document.documentElement.style.setProperty(k,vars[k]);" +
              "var m=document.querySelector('meta[name=\"theme-color\"]');if(m&&vars['--bg'])m.setAttribute('content',vars['--bg']);}}catch(e){}",
          }}
        />
        <AppGuard />
        <SplashIntro />
        {children}
      </body>
    </html>
  );
}
