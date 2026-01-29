Kiwi Web Dashboard (Plotly + SSE)

This repository provides a web-based dashboard for visualizing Kiwi sensor data in real time. Sensor measurements are received over UDP, forwarded to the browser using Server-Sent Events (SSE), and rendered using Plotly.

Overview

Web dashboard for real-time sensor visualization

Matches the behavior of existing Kiwi clients

Focused on clarity, performance, and ease of extension

Key Features
Live Visualization

Supports the following sensors:

Accelerometer

Gyroscope

Magnetometer

For each sensor:

X, Y, Z axes

Magnitude

Polar views:

Theta (angle from Z-axis)

Phi (angle in the XY plane)

Controls

Stream selector:

All

Accel

Gyro

Mag

Pause and resume live updates

Toggle individual traces:

X

Y

Z

Magnitude

Data Recording and Export

Record data independently per sensor

Export options:

CSV file per sensor

Excel (.xlsx) file with one sheet per sensor

Architecture (High Level)

UDP source (dummy server or real hardware) sends sensor measurements

Rust backend:

Listens for UDP packets

Buffers measurements for a short interval

Publishes data to clients using SSE

Browser:

Subscribes to /events

Renders plots using Plotly

Handles recording and export

Project Structure
web/
- index.html   # Dashboard layout and UI
- plot.js      # SSE handling, plotting logic, recording, exports
- style.css    # Styling for the dashboard

The web dashboard frontend is located in:
plotly-client/web/

The backend serves files from the web/ directory

The Plotly-based web dashboard is served by the `plotly-client` crate.

The SSE endpoint is exposed at /events

Running the Project (Windows)

Open two terminals from the repository root.

Terminal 1 — Start UDP dummy server
cargo run --release -p udp-dummy-server

Terminal 2 — Start web server (Plotly client)
cargo run --release -p plotly-client


Open the dashboard in your browser:

http://localhost:8080

Verification Checklist

Before sharing the repository, confirm the following:

Live plots update continuously

Pause and resume work correctly

Stream selector filters data by sensor

CSV export works per sensor

Excel export creates one sheet per sensor

Notes

The frontend is fully contained in the web/ directory

The backend is responsible for:

Serving static files

Streaming buffered measurements over SSE

The dashboard can be connected to real hardware by replacing the UDP dummy server with the actual Kiwi sensor UDP source