# Air pen guide

The air pen tracks your index fingertip with your webcam and draws on the current webpage. Tracking runs locally in the extension.

## Set up

From the project folder, run `npm ci`, then `npm run setup:air`. The second command copies the MediaPipe runtime and downloads the hand model. Reload Margin at `chrome://extensions` and refresh the webpage.

## Draw

1. Open Margin on a regular HTTP or HTTPS webpage.
2. Under **Air pen**, choose **Hold Space to draw** or **Pinch to draw**.
3. Click **Start camera** and allow camera access.
4. Keep one hand visible. In hold mode, hold Space while the webpage has focus, or hold the **Hold to draw** button in the panel. In pinch mode, touch your thumb and index finger together to draw.
5. Click **Stop camera** when finished.

Good lighting and a clear view of your hand help tracking. If the model is missing, run the setup command and reload the extension. If Space is typing into a field, click the webpage first. Use the normal pen controls to undo or clear drawings.
