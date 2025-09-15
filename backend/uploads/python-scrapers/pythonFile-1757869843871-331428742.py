#!/usr/bin/env python3
"""
Gosport.az Brand Scraper - Standalone Version

Bu scraper gosport.az saytından bütün brand məlumatlarını (ad, logo, link) çıxarır.
İstifadə üçün sadəcə bu faylı run edin: python3 standalone_scraper.py

Nəticə: gosport_brands.json faylında saxlanılır
"""

import requests
from bs4 import BeautifulSoup
import json
from datetime import datetime
from urllib.parse import urljoin, urlparse
import time
import sys

class GosportScraper:
    def __init__(self):
        self.base_url = "https://gosport.az"
        self.brands_url = "https://gosport.az/brands"
        self.session = requests.Session()
        self.session.headers.update({
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
        })
    
    def get_page(self, url, retries=3):
        """Səhifəni yükləyir və BeautifulSoup obyekti qaytarır"""
        for attempt in range(retries):
            try:
                print(f"📄 Səhifə yüklənir: {url}")
                response = self.session.get(url, timeout=10)
                response.raise_for_status()
                return BeautifulSoup(response.content, 'html.parser')
            except requests.RequestException as e:
                print(f"⚠️  Xəta (cəhd {attempt + 1}/{retries}): {e}")
                if attempt < retries - 1:
                    time.sleep(2)
                else:
                    raise
    
    def extract_brands_from_page(self, soup):
        """Səhifədən brand məlumatlarını çıxarır"""
        brands_list = []
        
        # Brand konteynerini tap
        brand_containers = soup.find_all('div', class_='brand-item')
        
        if not brand_containers:
            # Alternativ selektorlar
            brand_containers = soup.find_all('a', href=lambda x: x and '/brand/' in x)
        
        for container in brand_containers:
            try:
                # Link çıxarma
                if container.name == 'a':
                    link_element = container
                else:
                    link_element = container.find('a')
                
                if not link_element or not link_element.get('href'):
                    continue
                
                brand_link = urljoin(self.base_url, link_element.get('href'))
                
                # Logo çıxarma
                img_element = container.find('img')
                brand_logo = ""
                brand_name = ""
                
                if img_element:
                    if img_element.get('src'):
                        brand_logo = urljoin(self.base_url, img_element.get('src'))
                    
                    # Ad çıxarma (img alt-dan və ya title-dan)
                    brand_name = img_element.get('alt', '').strip()
                    if not brand_name:
                        brand_name = img_element.get('title', '').strip()
                
                # Əgər ad tapılmadısa, link mətnindən götür
                if not brand_name:
                    brand_name = link_element.get_text(strip=True)
                
                # Əgər hələ də ad yoxdursa, URL-dən çıxar
                if not brand_name:
                    url_parts = brand_link.split('/')
                    if len(url_parts) > 1:
                        brand_name = url_parts[-1].replace('-', ' ').title()
                
                if brand_name and brand_link:
                    brands_list.append({
                        'name': brand_name,
                        'link': brand_link,
                        'logo': brand_logo
                    })
            
            except Exception as e:
                print(f"⚠️  Brand çıxarılarkən xəta: {e}")
                continue
        
        return brands_list
    
    def check_pagination(self, soup, brands_list):
        """Səhifələmə yoxlayır və növbəti səhifələri emal edir"""
        try:
            # İlk olaraq bütün linkləri yoxla
            all_links = soup.find_all('a', href=True)
            
            # Pagination linkləri üçün müxtəlif selektorlar
            pagination_selectors = [
                ('div', 'pagination'),
                ('nav', 'pagination'), 
                ('ul', 'page-numbers'),
                ('div', 'page-links'),
                ('div', 'pager'),
                ('nav', 'pager'),
                ('ul', 'pagination'),
                ('div', 'page-navigation')
            ]
            
            pagination = None
            for tag, class_name in pagination_selectors:
                pagination = soup.find(tag, class_=class_name)
                if pagination:
                    print(f"🔍 Pagination tapıldı: {tag}.{class_name}")
                    break
            
            # Əgər pagination konteyner tapılmadısa, bütün linklərdə axtar
            if not pagination:
                print("🔍 Pagination konteyner tapılmadı, bütün linklərdə axtarılır...")
                page_links = all_links
            else:
                page_links = pagination.find_all('a', href=True)
            
            # Pagination linkləri analiz et
            found_pages = set()
            
            for link in page_links:
                href = link.get('href', '')
                link_text = link.get_text(strip=True)
                
                # Müxtəlif pagination pattern-ləri yoxla
                is_page_link = (
                    'page=' in href or 
                    '/page/' in href or
                    '?p=' in href or
                    '&p=' in href or
                    link_text.isdigit() or
                    link_text.lower() in ['next', 'növbəti', 'sonrakı', '>', '»']
                )
                
                if is_page_link and href:
                    # Tam URL yarat
                    if href.startswith('http'):
                        next_page_url = href
                    else:
                        next_page_url = urljoin(self.base_url, href)
                    
                    # Təkrarlanmanı önlə
                    if next_page_url not in getattr(self, '_processed_pages', set()):
                        if not hasattr(self, '_processed_pages'):
                            self._processed_pages = set()
                        
                        # Əgər bu URL artıq emal edilmişsə, keç
                        if next_page_url in self._processed_pages:
                            continue
                            
                        self._processed_pages.add(next_page_url)
                        found_pages.add(next_page_url)
                        
                        print(f"📄 Növbəti səhifə tapıldı: {next_page_url} (link text: '{link_text}')")
            
            # Tapılan səhifələri emal et
            for next_page_url in found_pages:
                try:
                    print(f"🔄 Səhifə yüklənir: {next_page_url}")
                    next_soup = self.get_page(next_page_url)
                    page_brands = self.extract_brands_from_page(next_soup)
                    
                    if page_brands:
                        brands_list.extend(page_brands)
                        print(f"✅ {len(page_brands)} brand tapıldı")
                        
                        # Rekursiv olaraq növbəti səhifələri yoxla
                        self.check_pagination(next_soup, brands_list)
                    else:
                        print("⚠️  Bu səhifədə brand tapılmadı")
                        
                except Exception as e:
                    print(f"⚠️  Səhifə yüklənərkən xəta: {e}")
                    continue
        
        except Exception as e:
            print(f"⚠️  Pagination yoxlanılarkən xəta: {e}")
    
    def remove_duplicates(self, brands_list):
        """Təkrarlanan brandları silir"""
        seen_names = set()
        unique_brands = []
        
        for brand in brands_list:
            name_lower = brand['name'].lower().strip()
            if name_lower not in seen_names:
                seen_names.add(name_lower)
                unique_brands.append(brand)
        
        return unique_brands
    
    def scrape_brands(self):
        """Əsas scraping funksiyası"""
        print("🚀 Gosport.az Brand Scraper başladı...")
        print(f"🎯 Hədəf URL: {self.brands_url}")
        
        try:
            # İlk səhifəni yüklə
            soup = self.get_page(self.brands_url)
            
            # Brandları çıxar
            all_brands = self.extract_brands_from_page(soup)
            print(f"✅ İlk səhifədən {len(all_brands)} brand tapıldı")
            
            # Pagination yoxla və digər səhifələri emal et
            self.check_pagination(soup, all_brands)
            
            # Təkrarları sil
            unique_brands = self.remove_duplicates(all_brands)
            
            # Nəticəni sırala
            unique_brands.sort(key=lambda x: x['name'].lower())
            
            print(f"\n🎉 Toplam {len(unique_brands)} unikal brand tapıldı!")
            
            return unique_brands
            
        except Exception as e:
            print(f"❌ Scraping zamanı xəta: {e}")
            return []
    
    def save_to_json(self, brands, filename=None):
        """Nəticələri JSON faylına saxlayır"""
        try:
            # Create scraped_datas directory if it doesn't exist
            import os
            scraped_datas_dir = "scraped_datas"
            if not os.path.exists(scraped_datas_dir):
                os.makedirs(scraped_datas_dir)
            
            # Generate timestamp filename if not provided
            if filename is None:
                timestamp = datetime.now().isoformat().replace(':', '-').replace('.', '-')
                filename = f"gosport_brands_{timestamp}.json"
            
            # Full path with scraped_datas directory
            filepath = os.path.join(scraped_datas_dir, filename)
            
            data = {
                "scraping_date": datetime.now().isoformat(),
                "source_url": "https://gosport.az/brands",
                "total_brands": len(brands),
                "brands": brands
            }
            
            with open(filepath, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            
            print(f"💾 Nəticələr {filepath} faylına saxlanıldı")
            return filepath
            
        except Exception as e:
            print(f"❌ Fayl saxlanılarkən xəta: {e}")
            return None

def main():
    """Əsas funksiya"""
    print("="*60)
    print("🏪 GOSPORT.AZ BRAND SCRAPER")
    print("="*60)
    
    scraper = GosportScraper()
    
    # Brandları scrape et
    brands = scraper.scrape_brands()
    
    if brands:
        # JSON faylına saxla
        filepath = scraper.save_to_json(brands)
        
        if filepath:
            print("\n📊 NƏTICƏLƏR:")
            print("-" * 40)
            
            for i, brand in enumerate(brands[:10], 1):  # İlk 10 brandı göstər
                print(f"{i:2d}. {brand['name']}")
                print(f"    🔗 Link: {brand['link']}")
                if brand['logo']:
                    print(f"    🖼️  Logo: {brand['logo']}")
                print()
            
            if len(brands) > 10:
                print(f"... və daha {len(brands) - 10} brand")
            
            print(f"\n✅ Bütün {len(brands)} brand uğurla saxlanıldı!")
            print(f"📁 Fayl: {filepath}")
        else:
            print("❌ Faylın saxlanılmasında problem yarandı")
    else:
        print("❌ Heç bir brand tapılmadı")
    
    print("\n🏁 Scraper tamamlandı!")

if __name__ == "__main__":
    main()