================================================================
  Doodle Text  -  Photoshop Plugin  v1.0.0
================================================================

Turns a rough lasso loop into a doodle speech bubble:
black blob + white outline + white handwritten text + small hearts.


----------------------------------------------------------------
1. INSTALL (30 seconds)
----------------------------------------------------------------

1) Extract this whole zip to any folder first.
   IMPORTANT: do not double-click INSTALL.bat from inside the
   zip viewer - extract it properly first.

2) Double-click  INSTALL.bat
   You should see "INSTALL SUCCESSFUL".

3) Restart Photoshop (if it is running).

No admin rights needed.
No Creative Cloud needed.
Just Photoshop on Windows.


----------------------------------------------------------------
2. HOW TO USE
----------------------------------------------------------------

1) Open an image in Photoshop.

2) Pick the Lasso tool (press L) and draw a rough loop.
   It does NOT need to be round or neat - in fact the sloppier
   the loop, the more natural the result looks.
   The plugin smooths out the jitter automatically.

3) Open the panel:
   Window  ->  Extensions (Legacy)  ->  Doodle Text

   On a Chinese UI:
   ChuangKou (Chuang Kou) -> KuoZhan (JiuBan) -> WenZi TuYa Kuai

4) The panel shows a green line:
   "Detected selection (420 x 980 px)"  <- it found your loop.

5) Type your text, click the big Generate button.

The black blob becomes YOUR drawn shape, wrapped in a white
outline, with the text centered inside.

If you skip the lasso step, it generates a default tall blob.
If your loop is very narrow and tall (height/width > 3.2),
the text automatically switches to a vertical layout.


----------------------------------------------------------------
3. PANEL OPTIONS
----------------------------------------------------------------

Shape mode
   Auto          - use my selection if there is one, else random
   Selection     - require a selection (errors if none)
   Random        - always generate a random blob

Text          One line per row. Enter for a new line.
              Each line is auto offset and randomly tilted.

Font          Lists the 6 handwriting fonts if installed.
              Falls back to the system KaiTi if none found.

Font size     Base size; auto-scaled to fit the blob.

Outline       White outline thickness in pixels.

Tilt          Random rotation per text line (degrees).

Block tilt    Random rotation of the whole blob.
              (Only applied in random mode, not with your own
               selection - so your shape stays exactly yours.)

Doodles       Small hearts and dots inside the blob.


Everything is generated as separate, editable layers.
Not happy? Ctrl+Z and click Generate again for a new random tilt.


----------------------------------------------------------------
4. FONTS (IMPORTANT)
----------------------------------------------------------------

No fonts are bundled - the fonts requested are commercial
licenses and cannot be redistributed.

For the handwritten look, install any of these yourself
(buy from the foundry of your choice):

   Hanyi Paopaoyun        (汉仪泡泡云)
   AZhu Paopaoti          (阿朱泡泡体)
   Shangshou Paopao       (上首泡泡手写体)
   FZ Miaowu              (方正喵呜体)
   Lai Jianghu Mo Nuan    (赖江湖墨暖圆书)
   LeMi Xiaoxiong Riji    (乐米小熊日记体)

To install: double-click the .ttf / .otf, click Install,
then restart Photoshop and press Refresh in the panel.

Without any of them the plugin still works, but it will use
the plain system KaiTi font, which looks less playful.


----------------------------------------------------------------
5. COMPATIBILITY
----------------------------------------------------------------

Photoshop 2021 (22.x) through 2026 (27.x) and newer.
Extension type: CEP panel (long-term Adobe supported).

Operating system: Windows 10 / 11.

Note: CEP is Adobe's legacy panel system, but it is still
shipped in every Photoshop release including 2026, and it is
the most reliable way to install a panel without Creative Cloud.

The manifest declares host support as version range
[21.0, 99.9], which means Photoshop 2021 and everything above.

If a future Photoshop build ever removes CEP support entirely,
use the standalone script instead (see below) - it works on
every version regardless.


----------------------------------------------------------------
6. FALLBACK: STANDALONE SCRIPT
----------------------------------------------------------------

File:  standalone\DoodleText.jsx

Works on ANY Photoshop version, no plugin system involved.
Requires no installation.

Usage:
   1) Draw your lasso loop on the image
   2) Menu: File -> Scripts -> Browse...
   3) Select DoodleText.jsx
   4) Fill in the dialog and click OK

For quicker access, copy DoodleText.jsx into:
   <Photoshop install dir>\Presets\Scripts\
It will then appear directly in the File -> Scripts menu.


----------------------------------------------------------------
7. UNINSTALL
----------------------------------------------------------------

Just delete this folder:

   %APPDATA%\Adobe\CEP\extensions\com.momo.doodletext

Nothing else is touched. The only registry key written is
PlayerDebugMode under HKCU\SOFTWARE\Adobe\CSXS.* which is
harmless and shared by all unsigned CEP extensions.


----------------------------------------------------------------
8. TROUBLESHOOTING
----------------------------------------------------------------

Panel does not appear in Window -> Extensions (Legacy):
   - Make sure Photoshop was fully restarted after install
   - Check the folder exists:
     %APPDATA%\Adobe\CEP\extensions\com.momo.doodletext
     and that it contains CSXS\manifest.xml
   - Re-run INSTALL.bat

Panel appears but is blank / white:
   - Photoshop version older than 2021? Use the standalone
     script instead.
   - Try closing and reopening the panel.

Nothing happens when clicking Generate:
   - Make sure a document is open
   - Look at the status line under the button for the error

"Detected selection" never turns green:
   - Draw the loop AFTER opening the panel, or click the panel
     once to refresh. The panel polls every 3 seconds.
