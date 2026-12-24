# Builds a small stand-in for an IRCC form: encrypted (AES-128, empty user password,
# owner password set), with an XFA template, a datasets packet holding a code list
# and form data, and a title naming the form. Usage: make_xfa.py CODE > out.pdf
import io, sys
from pypdf import PdfWriter
from pypdf.generic import ArrayObject, DecodedStreamObject, DictionaryObject, NameObject, TextStringObject

code = sys.argv[1] if len(sys.argv) > 1 else 'IMM 5257'
template = f'<template xmlns="http://www.xfa.org/schema/xfa-template/3.3/"><subform name="form1"><draw><value><text>{code} (09-2023) E</text></value></draw></subform></template>'
datasets = '''<xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"
><LOVFile><LOV><CountryOfBirthList><CountryOfBirth lic="">x</CountryOfBirth><CountryOfBirth lic="045">Turkey</CountryOfBirth></CountryOfBirthList></LOV></LOVFile
><xfa:data
><form1><Page1><PersonalDetails><Name><FamilyName/><GivenName/></Name><PlaceBirthCountry/><Row1 xfa:dataNode="dataGroup"/></PersonalDetails></Page1></form1
></xfa:data
></xfa:datasets>'''
w = PdfWriter()
w.add_blank_page(612, 792)
def stream(text):
    s = DecodedStreamObject(); s.set_data(text.encode()); return w._add_object(s)
xfa = ArrayObject([TextStringObject('template'), stream(template), TextStringObject('datasets'), stream(datasets)])
w._root_object[NameObject('/AcroForm')] = DictionaryObject({NameObject('/XFA'): xfa, NameObject('/Fields'): ArrayObject()})
w.add_metadata({'/Title': f'{code} E : test form'})
w.encrypt(user_password='', owner_password='owner-secret', algorithm='AES-128')
buf = io.BytesIO(); w.write(buf); sys.stdout.buffer.write(buf.getvalue())
