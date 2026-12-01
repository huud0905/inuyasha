#!/usr/bin/env node
/**
 * Patches generated Capacitor Android & iOS projects for full-screen landscape gameplay.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CAP_ROOT = path.resolve(__dirname, "..");

function patchAndroid() {
  const manifestPath = path.join(CAP_ROOT, "android", "app", "src", "main", "AndroidManifest.xml");
  if (!fs.existsSync(manifestPath)) return;
  let xml = fs.readFileSync(manifestPath, "utf8");

  if (!xml.includes('android:screenOrientation=')) {
    xml = xml.replace(
      /<activity([^>]*android:name="[^"]*MainActivity"[^>]*)>/,
      '<activity$1 android:screenOrientation="sensorLandscape">'
    );
  }
  if (!xml.includes('android:hardwareAccelerated=')) {
    xml = xml.replace(
      /<application\b/,
      '<application android:hardwareAccelerated="true" android:usesCleartextTraffic="true"'
    );
  }
  fs.writeFileSync(manifestPath, xml, "utf8");

  // Fullscreen immersive mode in MainActivity.java
  const javaDir = path.join(CAP_ROOT, "android", "app", "src", "main", "java", "com", "huud", "inuyasha", "mobile");
  const mainActPath = path.join(javaDir, "MainActivity.java");
  if (fs.existsSync(mainActPath)) {
    const javaCode = `package com.huud.inuyasha.mobile;

import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemUI();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemUI();
        }
    }

    private void hideSystemUI() {
        View decorView = getWindow().getDecorView();
        decorView.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_FULLSCREEN
        );
    }
}
`;
    fs.writeFileSync(mainActPath, javaCode, "utf8");
  }
  console.log("[configure_native_projects] Patched Android for immersive sensorLandscape.");
}

function patchIos() {
  const plistPath = path.join(CAP_ROOT, "ios", "App", "App", "Info.plist");
  if (!fs.existsSync(plistPath)) return;
  let plist = fs.readFileSync(plistPath, "utf8");

  const landscapeArray = `<array>
\t\t<string>UIInterfaceOrientationLandscapeLeft</string>
\t\t<string>UIInterfaceOrientationLandscapeRight</string>
\t</array>`;

  plist = plist.replace(
    /<key>UISupportedInterfaceOrientations<\/key>\s*<array>[\s\S]*?<\/array>/,
    `<key>UISupportedInterfaceOrientations</key>\n\t${landscapeArray}`
  );
  plist = plist.replace(
    /<key>UISupportedInterfaceOrientations~ipad<\/key>\s*<array>[\s\S]*?<\/array>/,
    `<key>UISupportedInterfaceOrientations~ipad</key>\n\t${landscapeArray}`
  );
  if (!plist.includes("<key>UIStatusBarHidden</key>")) {
    plist = plist.replace(
      "</dict>\n</plist>",
      `\t<key>UIStatusBarHidden</key>\n\t<true/>\n\t<key>UIRequiresFullScreen</key>\n\t<true/>\n\t<key>UIViewControllerBasedStatusBarAppearance</key>\n\t<false/>\n</dict>\n</plist>`
    );
  }
  fs.writeFileSync(plistPath, plist, "utf8");
  console.log("[configure_native_projects] Patched iOS Info.plist for fullscreen landscape.");
}

patchAndroid();
patchIos();
