# cosmic-weave

Cosmic Weave is an interactive generative art experiment that transforms thousands of particles into a Saturn-like structure, responding to real-time hand gestures.

Using computer vision–based hand tracking, users can rotate, distort, expand, and disperse the particle system as if weaving cosmic matter with their hands.

## Features
- Saturn-inspired particle formation (planet body + rings)
- Real-time hand tracking interaction (MediaPipe Hands)
- Gesture-based controls:
  - Open palm: particle explosion (Big Bang–like expansion)
  - Fist: return to the original Saturn form
  - Pinch: zoom in/out
  - Palm rotation: rotate the Saturn structure
  - V-sign: toggle warp mode
- Organic “tissue-like” particle connections after dispersion
- Smooth physics-based transitions between states

## Tech Stack
- Three.js (WebGL rendering)
- MediaPipe Hands (real-time hand tracking)
- JavaScript (ES Modules)
- Canvas-generated particle sprites

## Interaction Concept
Rather than directly manipulating meshes, Cosmic Weave treats space as a fabric made of particles.
Gestures apply forces to this fabric, creating transitions between structured order and chaotic dispersion.

## Running Locally
```bash
npm install
npm run dev
```

Make sure your browser has camera access enabled.