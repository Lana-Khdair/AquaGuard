#!/usr/bin/env python3
"""Compile the actual firmware assessment functions on the host (no ESP32 emulation)."""
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
source = (root / "firmware/sketch.ino").read_text()


def section(start, end):
    return source[source.index(start):source.index(end)]


code = '#include <cmath>\n#include <cassert>\n#include <cstring>\n#include <iostream>\nusing std::isnan;\n'
code += section('enum Level {', '// ---------- SENSOR HELPERS')
code += section('Level classifyPH(', '// ---------- LED CONTROL')
code += section('void assessWater()', '// ---------- SERIAL MONITOR')
code += r'''
int main() {
    int checks = 0;
    auto check = [&](bool value) { assert(value); ++checks; };
    for (float v : {6.5f, 7.2f, 8.5f}) check(classifyPH(v)==NORMAL);
    for (float v : {6.0f, 6.49f, 8.51f, 9.0f}) check(classifyPH(v)==WARNING);
    for (float v : {5.99f, 9.01f}) check(classifyPH(v)==CRITICAL);
    for (float v : {0.f, 4.f}) check(classifyTurbidity(v)==NORMAL);
    for (float v : {4.01f, 5.f}) check(classifyTurbidity(v)==WARNING);
    check(classifyTurbidity(5.01f)==CRITICAL);
    for (float v : {0.f, 500.f}) check(classifyTDS(v)==NORMAL);
    for (float v : {500.1f, 900.f}) check(classifyTDS(v)==WARNING);
    check(classifyTDS(900.1f)==CRITICAL);
    for (float v : {10.f, 25.f}) check(classifyTemp(v)==NORMAL);
    for (float v : {5.f, 9.99f, 25.01f, 30.f}) check(classifyTemp(v)==WARNING);
    for (float v : {4.99f, 30.01f}) check(classifyTemp(v)==CRITICAL);
    for (float v : {0.2f, 1.f}) check(classifyChlorine(v)==NORMAL);
    for (float v : {0.1f, 0.19f, 1.01f, 5.f}) check(classifyChlorine(v)==WARNING);
    for (float v : {0.09f, 5.01f}) check(classifyChlorine(v)==CRITICAL);
    ph=7.2; turb=0.5; tds=300; cl=0.3; temp=23;
    assessWater(); check(!strcmp(waterStatus,"NORMAL"));
    turb=4.5; assessWater(); check(!strcmp(waterStatus,"WARNING"));
    turb=6; assessWater(); check(!strcmp(waterStatus,"CRITICAL"));
    phFault=sensorFault=true; ph=NAN;
    assessWater(); check(!strcmp(waterStatus,"CRITICAL"));
    check(!assessmentComplete); check(!strcmp(deviceStatus,"SENSOR_FAULT"));
    turb=0.5; assessWater(); check(!strcmp(waterStatus,"UNKNOWN"));
    phFault=sensorFault=false; ph=7.2;
    assessWater(); check(!strcmp(waterStatus,"NORMAL"));
    check(assessmentComplete); check(faultCode==nullptr);
    tempFault=sensorFault=true; temp=NAN;
    assessWater(); check(!strcmp(faultCode,"TEMP_SENSOR_ERROR"));
    check(!strcmp(waterStatus,"UNKNOWN"));
    std::cout << checks << " firmware classification/assessment checks passed\n";
}
'''
with tempfile.TemporaryDirectory(prefix="aquaguard-firmware-") as tmp:
    cpp = Path(tmp) / 'classification.cpp'
    cpp.write_text(code)
    binary = Path(tmp) / 'classification'
    subprocess.run(['c++', '-std=c++17', str(cpp), '-o', str(binary)], check=True)
    subprocess.run([str(binary)], check=True)
